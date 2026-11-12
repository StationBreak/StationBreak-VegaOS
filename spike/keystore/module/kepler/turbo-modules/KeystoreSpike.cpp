#include "KeystoreSpike.h"

#include <apmf/iface/com/amazon/apmf/ICredential.h>
#include <apmf/iface/com/amazon/kepler/security/IKeplerSecurityModule.h>
#include <apmf/iface/com/amazon/kepler/keystore/IKeystoreModule.h>
#include <apmf/iface/com/amazon/kepler/keystore/IKeystore.h>
#include <apmf/iface/com/amazon/kepler/keystore/IKeystoreKey.h>
#include <apmf/iface/com/amazon/kepler/keystore/IKeystoreSymmetricKeyBuilder.h>
#include <apmf/iface/com/amazon/kepler/keystore/SecurityLevel.h>
#include <apmf/iface/com/amazon/kepler/keystore/BlockMode.h>
#include <apmf/iface/com/amazon/kepler/keystore/NoSuchKeyError.h>
#include <apmf/iface/com/amazon/kepler/crypto/ICrypto.h>
#include <apmf/iface/com/amazon/kepler/crypto/ISymmetricAlgorithm.h>
#include <apmf/iface/com/amazon/kepler/crypto/ISymmetricKey.h>
#include <apmf/iface/com/amazon/kepler/crypto/IGcmContextBuilder.h>
#include <apmf/iface/com/amazon/kepler/crypto/IEncryptionContext.h>
#include <apmf/iface/com/amazon/kepler/crypto/IDecryptionContext.h>
#include <apmf/iface/com/amazon/kepler/crypto/IKeyWithExportability.h>

#include <cstdio>
#include <fstream>
#include <typeinfo>
#include <vector>

namespace ks = apmf::iface::com::amazon::kepler::keystore;
namespace cr = apmf::iface::com::amazon::kepler::crypto;
namespace sec = apmf::iface::com::amazon::kepler::security;
using Bytes = std::vector<uint8_t>;

namespace {
const char* B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

std::string b64enc(const Bytes& in) {
    std::string out;
    size_t i = 0;
    for (; i + 2 < in.size(); i += 3) {
        uint32_t v = (in[i] << 16) | (in[i + 1] << 8) | in[i + 2];
        out += B64[v >> 18]; out += B64[(v >> 12) & 63]; out += B64[(v >> 6) & 63]; out += B64[v & 63];
    }
    if (i + 1 == in.size()) {
        uint32_t v = in[i] << 16;
        out += B64[v >> 18]; out += B64[(v >> 12) & 63]; out += "==";
    } else if (i + 2 == in.size()) {
        uint32_t v = (in[i] << 16) | (in[i + 1] << 8);
        out += B64[v >> 18]; out += B64[(v >> 12) & 63]; out += B64[(v >> 6) & 63]; out += '=';
    }
    return out;
}

Bytes b64dec(const std::string& s) {
    Bytes out;
    uint32_t acc = 0; int bits = 0;
    for (char c : s) {
        if (c == '=') break;
        const char* p = std::strchr(B64, c);
        if (!p || c == 0) throw std::runtime_error("bad base64");
        acc = (acc << 6) | (p - B64); bits += 6;
        if (bits >= 8) { bits -= 8; out.push_back((acc >> bits) & 0xFF); }
    }
    return out;
}

std::string gStage;
std::string gAttempts;
std::string jerr(const std::string& stage, const std::exception& e) {
    std::string m = e.what();
    for (auto& c : m) if (c == '"' || c == '\\' || c < 0x20) c = ' ';
    return "{\"error\":\"" + stage + "/" + gStage + ": " + typeid(e).name() + ": " + m + "\"}";
}

struct Ctx {
    apmf::Ptr<ks::IKeystore> store;
    apmf::Ptr<cr::ICrypto> crypto;
    std::string cryptoPath;
};

Ctx getCtx() {
    auto proc = apmf::GetProcessObject();
    gStage = "getComponent(security)";
    auto secComp = proc->getComponent("/com.amazon.kepler.security");
    gStage = "query IKeplerSecurityModule";
    auto secMod = secComp.QueryInterface<sec::IKeplerSecurityModule>();
    gStage = "getCurrentContextCredential";
    auto cred = secMod->getCurrentContextCredential();
    Ctx c;
    gAttempts.clear();
    for (const char* path : {"/com.amazon.kepler.keystore", "/com.amazon.kepler.keystore.keyvault"}) {
        if (c.store) break;
        try {
            gStage = std::string("getComponent ") + path;
            auto ksComp = proc->getComponent(path);
            auto ksMod = ksComp.QueryInterface<ks::IKeystoreModule>();
            auto tryIt = [&](const char* label, auto fn) {
                if (c.store) return;
                try { c.store = fn(); gAttempts += std::string(path) + ":" + label + "=ok;"; c.cryptoPath = path; }
                catch (const std::exception& e) { gAttempts += std::string(path) + ":" + label + "=" + e.what() + ";"; }
            };
            for (const char* nm : {"tv.stationbreak.kspike", "default"}) {
                try { auto k = ksMod->getNamedKeystore(nm); gAttempts += std::string(path) + ":named(" + nm + ")=ok;"; }
                catch (const std::exception& e) { gAttempts += std::string(path) + ":named(" + nm + ")=" + e.what() + ";"; }
            }
            tryIt("mostSecure", [&] { return ksMod->getMostSecurePrivateKeystore(cred); });
            tryIt("TEE", [&] { return ksMod->getPrivateKeystore(cred, ks::SecurityLevel::SECURITY_LEVEL_TEE); });
            tryIt("SOFTWARE", [&] { return ksMod->getPrivateKeystore(cred, ks::SecurityLevel::SECURITY_LEVEL_SOFTWARE); });
            tryIt("fastest", [&] { return ksMod->getFastestPrivateKeystore(cred); });
        } catch (const std::exception& e) { gAttempts += std::string(path) + ":component=" + e.what() + ";"; }
    }
    if (!c.store) throw std::runtime_error("no keystore: " + gAttempts);
    gStage = "getComponent(crypto)";
    std::string cpath = (c.cryptoPath == "/com.amazon.kepler.keystore.keyvault") ? "/com.amazon.kepler.crypto.keyvault" : "/com.amazon.kepler.crypto";
    auto crComp = proc->getComponent(cpath.c_str());
    gStage = "query ICrypto";
    c.crypto = crComp.QueryInterface<cr::ICrypto>();
    gStage = "ok";
    return c;
}

const char* levelName(Ctx& c) {
    auto lvl = c.store->getSecurityLevel();
    if (lvl->value == ks::SecurityLevel::SECURITY_LEVEL_TEE.value) return "TEE";
    if (lvl->value == ks::SecurityLevel::SECURITY_LEVEL_SOFTWARE.value) return "REE";
    return "UNKNOWN";
}

apmf::Ptr<cr::ISymmetricKey> findKey(Ctx& c, const std::string& name) {
    return c.store->getKey(name).QueryInterface<cr::ISymmetricKey>();  // throws NoSuchKeyError
}

apmf::Ptr<cr::IGcmContextBuilder> gcm(Ctx& c, const Bytes& iv, const Bytes& aad, apmf::Ptr<cr::ISymmetricKey> key) {
    apmf::Ptr<cr::ISymmetricAlgorithm> aes;
    for (auto& a : c.store->getSupportedSymmetricAlgorithms())
        if (std::string(a->getName()) == cr::ISymmetricAlgorithm::AES256) aes = a;
    if (!aes) throw std::runtime_error("no Aes256");
    auto b = c.crypto->makeGcmCipherContextBuilder(aes);
    b->key(key);
    b->iv(iv);
    b->additionalData(aad);
    return b;
}

Bytes randomBytes(size_t n) {
    Bytes b(n);
    std::ifstream f("/dev/urandom", std::ios::binary);
    f.read(reinterpret_cast<char*>(b.data()), n);
    if (!f) throw std::runtime_error("urandom");
    return b;
}
}  // namespace

namespace myTM {
    KeystoreSpike::KeystoreSpike() : TM_API_NAMESPACE::KeplerTurboModule("KeystoreSpike") {}

    void KeystoreSpike::aggregateMethods(TM_API_NAMESPACE::MethodAggregator<TM_API_NAMESPACE::KeplerTurboModule>& m) const noexcept {
        m.addMethod("ensureKey", 1, &KeystoreSpike::ensureKey);
        m.addMethod("seal", 3, &KeystoreSpike::seal);
        m.addMethod("open", 4, &KeystoreSpike::open);
        m.addMethod("removeKey", 1, &KeystoreSpike::removeKey);
    }

    std::string KeystoreSpike::ensureKey(std::string name) {
        std::string stage = "ctx";
        try {
            Ctx c = getCtx();
            stage = "getKey";
            bool created = false;
            try {
                c.store->getKey(name);
            } catch (const ks::NoSuchKeyError&) {
                stage = "create";
                apmf::Ptr<cr::ISymmetricAlgorithm> aes;
                for (auto& a : c.store->getSupportedSymmetricAlgorithms())
                    if (std::string(a->getName()) == cr::ISymmetricAlgorithm::AES256) aes = a;
                if (!aes) throw std::runtime_error("no Aes256");
                auto b = c.store->makeSymmetricKeyBuilder();
                b->name(name);
                b->addBlockMode(ks::BlockMode::GCM);
                b->algorithm(aes);
                b->bits(256);
                b->purposes(std::vector<apmf::detail::String>{apmf::detail::String("ENCRYPT"), apmf::detail::String("DECRYPT")});
                b->exportable(false);
                b->buildGenerated();
                created = true;
            }
            stage = "verify";
            auto key = findKey(c, name);
            std::string exportable = "unknown";
            if (auto ex = key.TryQueryInterface<cr::IKeyWithExportability>())
                exportable = ex->isExportable() ? "true" : "false";
            return std::string("{\"created\":") + (created ? "true" : "false") + ",\"level\":\"" + levelName(c) +
                   "\",\"exportable\":\"" + exportable + "\",\"attempts\":\"" + gAttempts + "\"}";
        } catch (const std::exception& e) { return jerr(stage, e); }
    }

    std::string KeystoreSpike::seal(std::string name, std::string ptB64, std::string aadB64) {
        std::string stage = "ctx";
        try {
            Ctx c = getCtx();
            stage = "key";
            auto key = findKey(c, name);
            Bytes iv = randomBytes(12);
            stage = "encrypt";
            auto enc = gcm(c, iv, b64dec(aadB64), key)->buildEncryptionContext();
            auto ct = enc->encrypt(b64dec(ptB64));
            Bytes ctv(ct.data(), ct.data() + ct.size());
            return "{\"ivB64\":\"" + b64enc(iv) + "\",\"ctB64\":\"" + b64enc(ctv) + "\"}";
        } catch (const std::exception& e) { return jerr(stage, e); }
    }

    std::string KeystoreSpike::open(std::string name, std::string ivB64, std::string ctB64, std::string aadB64) {
        std::string stage = "ctx";
        try {
            Ctx c = getCtx();
            stage = "key";
            auto key = findKey(c, name);
            stage = "decrypt";
            auto dec = gcm(c, b64dec(ivB64), b64dec(aadB64), key)->buildDecryptionContext();
            auto pt = dec->decrypt(b64dec(ctB64));
            Bytes ptv(pt.data(), pt.data() + pt.size());
            return "{\"plaintextB64\":\"" + b64enc(ptv) + "\"}";
        } catch (const std::exception& e) { return jerr(stage, e); }
    }

    std::string KeystoreSpike::removeKey(std::string name) {
        std::string stage = "ctx";
        try {
            Ctx c = getCtx();
            stage = "remove";
            c.store->removeKey(c.store->getKey(name));
            return "{\"removed\":true}";
        } catch (const std::exception& e) { return jerr(stage, e); }
    }
}
