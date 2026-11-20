// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
#include "StationBreakKeystore.h"

#include <apmf/apmf_base.h>
#include <apmf/iface/com/amazon/apmf/ICredential.h>
#include <apmf/iface/com/amazon/apmf/NoSuchComponentError.h>
#include <apmf/iface/com/amazon/apmf/NotSupportedError.h>
#include <apmf/iface/com/amazon/apmf/SecurityError.h>
#include <apmf/iface/com/amazon/kepler/crypto/ICrypto.h>
#include <apmf/iface/com/amazon/kepler/crypto/IDecryptionContext.h>
#include <apmf/iface/com/amazon/kepler/crypto/IEncryptionContext.h>
#include <apmf/iface/com/amazon/kepler/crypto/IGcmContextBuilder.h>
#include <apmf/iface/com/amazon/kepler/crypto/IKeyWithExportability.h>
#include <apmf/iface/com/amazon/kepler/crypto/IKeyWithPurpose.h>
#include <apmf/iface/com/amazon/kepler/crypto/ISymmetricAlgorithm.h>
#include <apmf/iface/com/amazon/kepler/crypto/ISymmetricKey.h>
#include <apmf/iface/com/amazon/kepler/keystore/BlockMode.h>
#include <apmf/iface/com/amazon/kepler/keystore/IKeystore.h>
#include <apmf/iface/com/amazon/kepler/keystore/IKeystoreKey.h>
#include <apmf/iface/com/amazon/kepler/keystore/IKeystoreModule.h>
#include <apmf/iface/com/amazon/kepler/keystore/IKeystoreSymmetricKeyBuilder.h>
#include <apmf/iface/com/amazon/kepler/keystore/NoSuchKeyError.h>
#include <apmf/iface/com/amazon/kepler/keystore/NoSuchKeystoreError.h>
#include <apmf/iface/com/amazon/kepler/keystore/SecurityLevel.h>
#include <apmf/iface/com/amazon/kepler/security/IKeplerSecurityModule.h>
#include <apmf/process.h>
#include <apmf/ptr.h>

#include <cstddef>
#include <cstdint>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <type_traits>
#include <utility>
#include <vector>

namespace ks = apmf::iface::com::amazon::kepler::keystore;
namespace cr = apmf::iface::com::amazon::kepler::crypto;
namespace sec = apmf::iface::com::amazon::kepler::security;
namespace ap = apmf::iface::com::amazon::apmf;
namespace kt = com::amazon::kepler::turbomodule;
using Bytes = std::vector<uint8_t>;

namespace {

// Whether a software (REE) keystore may seal the session. FALSE until the owner decides (design section 4). Enforced
// on every getter call, in available(), seal(), open() and deleteKey(): a software level is `unavailable`.
constexpr bool ACCEPT_SOFTWARE_KEYSTORE = false;

// The key's purposes, as the keystore names them.
constexpr const char* PURPOSE_ENCRYPT = "ENCRYPT";
constexpr const char* PURPOSE_DECRYPT = "DECRYPT";

// The one key's name. Fixed, never derived from input.
constexpr const char* KEY_ALIAS = "tv.stationbreak.session.v1";

constexpr size_t IV_BYTES = 12;
constexpr size_t TAG_BYTES = 16;
// Bounds on what a call may carry (a sealed session is a few hundred bytes).
constexpr size_t MAX_PLAIN_BYTES = 16 * 1024;
constexpr size_t MAX_AAD_BYTES = 1024;

// The only things a call may reject with. They are the app's KEYSTORE_ERROR_CODES.
constexpr const char* ERR_UNAVAILABLE = "unavailable";
constexpr const char* ERR_KEY_MISSING = "keyMissing";
constexpr const char* ERR_KEY_INVALID = "keyInvalid";
constexpr const char* ERR_BAD_TAG = "badTag";
constexpr const char* ERR_FAILED = "failed";

// Thrown inside, mapped to a rejection at the entry point. Carries a code and nothing else: no what(), no text.
struct Fail {
    const char* code;
};

// One lock for every entry point: the keystore is used one call at a time.
std::mutex gMutex;

void wipe(void* data, size_t size) {
    volatile uint8_t* p = static_cast<volatile uint8_t*>(data);
    while (size-- > 0) *p++ = 0;
}

// Plaintext lives here, and is zeroed when it goes out of scope. Best effort: copies in the APMF marshalling and IPC
// buffers and in std::string copies made by the runtime are out of reach, and are accepted (design section 5).
struct Secret {
    Bytes bytes;
    Secret() = default;
    Secret(const Secret&) = delete;
    Secret& operator=(const Secret&) = delete;
    ~Secret() { wipe(bytes.data(), bytes.size()); }
};

struct WipeString {
    std::string& value;
    ~WipeString() { wipe(value.data(), value.size()); }
};

const char B64_ALPHABET[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

std::string b64encode(const uint8_t* in, size_t n) {
    std::string out;
    out.reserve((n + 2) / 3 * 4);
    size_t i = 0;
    for (; i + 2 < n; i += 3) {
        uint32_t v = (uint32_t(in[i]) << 16) | (uint32_t(in[i + 1]) << 8) | in[i + 2];
        out += B64_ALPHABET[v >> 18];
        out += B64_ALPHABET[(v >> 12) & 63];
        out += B64_ALPHABET[(v >> 6) & 63];
        out += B64_ALPHABET[v & 63];
    }
    if (i + 1 == n) {
        uint32_t v = uint32_t(in[i]) << 16;
        out += B64_ALPHABET[v >> 18];
        out += B64_ALPHABET[(v >> 12) & 63];
        out += "==";
    } else if (i + 2 == n) {
        uint32_t v = (uint32_t(in[i]) << 16) | (uint32_t(in[i + 1]) << 8);
        out += B64_ALPHABET[v >> 18];
        out += B64_ALPHABET[(v >> 12) & 63];
        out += B64_ALPHABET[(v >> 6) & 63];
        out += '=';
    }
    return out;
}

int b64value(char c) {
    if (c >= 'A' && c <= 'Z') return c - 'A';
    if (c >= 'a' && c <= 'z') return c - 'a' + 26;
    if (c >= '0' && c <= '9') return c - '0' + 52;
    if (c == '+') return 62;
    if (c == '/') return 63;
    return -1;
}

// Strict standard base64 with padding. Anything else (a stray character, wrong padding, too long) is `failed`.
void b64decode(const std::string& in, size_t maxBytes, Bytes& out) {
    if (in.size() % 4 != 0) throw Fail{ERR_FAILED};
    if (in.size() / 4 * 3 > maxBytes + 2) throw Fail{ERR_FAILED};
    out.clear();
    out.reserve(in.size() / 4 * 3);
    for (size_t i = 0; i < in.size(); i += 4) {
        const bool last = i + 4 == in.size();
        int v[4];
        int pad = 0;
        for (int k = 0; k < 4; ++k) {
            const char c = in[i + k];
            if (c == '=') {
                if (!last || k < 2) throw Fail{ERR_FAILED};
                v[k] = 0;
                ++pad;
            } else {
                if (pad > 0) throw Fail{ERR_FAILED};
                v[k] = b64value(c);
                if (v[k] < 0) throw Fail{ERR_FAILED};
            }
        }
        const uint32_t n = (uint32_t(v[0]) << 18) | (uint32_t(v[1]) << 12) | (uint32_t(v[2]) << 6) | uint32_t(v[3]);
        out.push_back(uint8_t(n >> 16));
        if (pad < 2) out.push_back(uint8_t((n >> 8) & 0xFF));
        if (pad < 1) out.push_back(uint8_t(n & 0xFF));
    }
    if (out.size() > maxBytes) throw Fail{ERR_FAILED};
}

enum class Level { Tee, Software, Unknown };

// What the pinned getter gave. `present` is false when the platform has no private keystore for this app.
struct Opened {
    bool present = false;
    Level level = Level::Unknown;
    apmf::Ptr<ks::IKeystore> store;
    apmf::Ptr<cr::ICrypto> crypto;
};

Level levelOf(const apmf::Ptr<ks::IKeystore>& store) {
    auto level = store->getSecurityLevel();
    if (level->value == ks::SecurityLevel::SECURITY_LEVEL_TEE.value) return Level::Tee;
    if (level->value == ks::SecurityLevel::SECURITY_LEVEL_SOFTWARE.value) return Level::Software;
    return Level::Unknown;
}

bool accepted(Level level) {
    return level == Level::Tee || (level == Level::Software && ACCEPT_SOFTWARE_KEYSTORE);
}

// The only getter: getMostSecurePrivateKeystore. The three errors it may answer with, and a missing component, mean
// "no usable keystore". Any other error is not caught here, so it ends as `failed`.
Opened openKeystore() {
    Opened opened;
    auto process = apmf::GetProcessObject();
    try {
        auto securityComponent = process->getComponent("/com.amazon.kepler.security");
        auto securityModule = securityComponent.QueryInterface<sec::IKeplerSecurityModule>();
        auto credential = securityModule->getCurrentContextCredential();
        auto keystoreComponent = process->getComponent("/com.amazon.kepler.keystore");
        auto keystoreModule = keystoreComponent.QueryInterface<ks::IKeystoreModule>();
        opened.store = keystoreModule->getMostSecurePrivateKeystore(credential);
    } catch (const ap::NotSupportedError&) {
        return opened;
    } catch (const ks::NoSuchKeystoreError&) {
        return opened;
    } catch (const ap::SecurityError&) {
        return opened;
    } catch (const ap::NoSuchComponentError&) {
        return opened;
    }
    opened.present = true;
    opened.level = levelOf(opened.store);
    if (accepted(opened.level)) {
        auto cryptoComponent = process->getComponent("/com.amazon.kepler.crypto");
        opened.crypto = cryptoComponent.QueryInterface<cr::ICrypto>();
    }
    return opened;
}

// openKeystore(), then the software-level rule. Every call that touches the key goes through here.
Opened requireKeystore() {
    Opened opened = openKeystore();
    if (!opened.present || !accepted(opened.level)) throw Fail{ERR_UNAVAILABLE};
    return opened;
}

apmf::Ptr<cr::ISymmetricAlgorithm> aes256(const Opened& opened) {
    for (auto& algorithm : opened.store->getSupportedSymmetricAlgorithms()) {
        if (std::string(algorithm->getName()) == cr::ISymmetricAlgorithm::AES256) return algorithm;
    }
    throw Fail{ERR_FAILED};
}

void createKey(const Opened& opened) {
    auto builder = opened.store->makeSymmetricKeyBuilder();
    builder->name(KEY_ALIAS);
    builder->addBlockMode(ks::BlockMode::GCM);
    builder->algorithm(aes256(opened));
    builder->bits(256);
    builder->purposes(std::vector<apmf::detail::String>{apmf::detail::String(PURPOSE_ENCRYPT), apmf::detail::String(PURPOSE_DECRYPT)});
    builder->exportable(false);
    builder->buildGenerated();
}

// Our own spec check on a key found under the alias. IKeyWithExportability is how a key says it is non-exportable; a
// key that does not answer cannot be shown to be, so it is refused (`failed`, nothing deleted, nothing sealed); the
// same for IKeyWithPurpose. The
// IDL has no key-length query, so AES-256 is guaranteed by createKey, not re-checked here.
apmf::Ptr<cr::ISymmetricKey> checkedKey(const apmf::Ptr<ks::IKeystoreKey>& found) {
    auto key = found.TryQueryInterface<cr::ISymmetricKey>();
    if (!key) throw Fail{ERR_KEY_INVALID};
    auto exportability = found.TryQueryInterface<cr::IKeyWithExportability>();
    if (!exportability) throw Fail{ERR_FAILED};
    if (exportability->isExportable()) throw Fail{ERR_KEY_INVALID};
    // Like exportability: a key that cannot state its purposes cannot be shown to have only ours.
    auto purposes = found.TryQueryInterface<cr::IKeyWithPurpose>();
    if (!purposes) throw Fail{ERR_FAILED};
    if (!purposes->hasPurpose(apmf::detail::String(PURPOSE_ENCRYPT)) ||
        !purposes->hasPurpose(apmf::detail::String(PURPOSE_DECRYPT))) {
        throw Fail{ERR_KEY_INVALID};
    }
    return key;
}

apmf::Ptr<cr::IGcmContextBuilder> gcm(
    const Opened& opened, const Bytes& iv, const Bytes& aad, const apmf::Ptr<cr::ISymmetricKey>& key) {
    auto builder = opened.crypto->makeGcmCipherContextBuilder(aes256(opened));
    builder->key(key);
    builder->iv(iv);
    builder->additionalData(aad);
    return builder;
}

Bytes toBytes(const apmf::detail::Array<uint8_t>& array) {
    return Bytes(array.data(), array.data() + array.size());
}

// A fresh 96-bit IV for every seal, from the platform's RNG. It is never reused, derived or kept; if the RNG throws
// or answers the wrong length, the seal fails.
Bytes freshIv(const Opened& opened) {
    auto random = opened.crypto->getRandom(int32_t(IV_BYTES));
    if (random.size() != IV_BYTES) throw Fail{ERR_FAILED};
    return toBytes(random);
}

kt::JSObject doAvailable() {
    Opened opened = openKeystore();
    const char* status = "unavailable";
    const char* level = "none";
    if (opened.present) {
        level = opened.level == Level::Tee ? "tee" : opened.level == Level::Software ? "software" : "unknown";
        if (accepted(opened.level)) status = "ok";
    }
    kt::JSObject result;
    result["contract"] = int32_t(myTM::kContractVersion);
    result["status"] = std::string(status);
    result["level"] = std::string(level);
    return result;
}

kt::JSObject doSeal(const std::string& plainB64, const std::string& aadB64) {
    Secret plain;
    Bytes aad;
    b64decode(plainB64, MAX_PLAIN_BYTES, plain.bytes);
    b64decode(aadB64, MAX_AAD_BYTES, aad);
    // The app always binds a header and the key name; an empty AAD is a caller bug, not something to seal under.
    if (aad.empty()) throw Fail{ERR_FAILED};

    Opened opened = requireKeystore();
    bool created = false;
    apmf::Ptr<ks::IKeystoreKey> found;
    try {
        found = opened.store->getKey(KEY_ALIAS);
    } catch (const ks::NoSuchKeyError&) {
        createKey(opened);
        created = true;
        found = opened.store->getKey(KEY_ALIAS);
    }
    auto key = checkedKey(found);

    Bytes iv = freshIv(opened);
    auto encryption = gcm(opened, iv, aad, key)->buildEncryptionContext();
    auto sealed = encryption->encrypt(plain.bytes);
    if (sealed.size() != plain.bytes.size() + TAG_BYTES) throw Fail{ERR_FAILED};

    kt::JSObject result;
    result["ivB64"] = b64encode(iv.data(), iv.size());
    result["ctB64"] = b64encode(sealed.data(), sealed.size());
    result["created"] = created;
    return result;
}

std::string doOpen(const std::string& ivB64, const std::string& ctB64, const std::string& aadB64) {
    Bytes iv, ct, aad;
    b64decode(ivB64, IV_BYTES, iv);
    b64decode(ctB64, MAX_PLAIN_BYTES + TAG_BYTES, ct);
    b64decode(aadB64, MAX_AAD_BYTES, aad);
    if (iv.size() != IV_BYTES || ct.size() < TAG_BYTES || aad.empty()) throw Fail{ERR_FAILED};

    Opened opened = requireKeystore();
    apmf::Ptr<ks::IKeystoreKey> found;
    try {
        found = opened.store->getKey(KEY_ALIAS);
    } catch (const ks::NoSuchKeyError&) {
        throw Fail{ERR_KEY_MISSING};
    }
    auto key = checkedKey(found);

    // The IDL declares no error for a tag failure, so none is mapped to `badTag` yet: it ends as `failed` until
    // device check 3 (design section 7) names the type that decrypt throws.
    auto decryption = gcm(opened, iv, aad, key)->buildDecryptionContext();
    auto opened_plain = decryption->decrypt(ct);
    Secret plain;
    plain.bytes = toBytes(opened_plain);
    wipe(const_cast<uint8_t*>(opened_plain.data()), opened_plain.size());
    return b64encode(plain.bytes.data(), plain.bytes.size());
}

struct Done {};

Done doDeleteKey() {
    Opened opened = requireKeystore();
    try {
        opened.store->removeKey(opened.store->getKey(KEY_ALIAS));
    } catch (const ks::NoSuchKeyError&) {
        // Already gone: that is the goal.
    }
    return Done{};
}

// The one entry-point shape. `work` runs under the lock inside try/catch(...); a Fail becomes its code and anything
// else becomes `failed`. The settle itself is guarded too. A rejection is a fixed code and nothing else: what() is
// never read. (The string overload of reject is used, not reject(Error): that one aborts on a runtime that predates
// TMAPI version 2.)
template <class T, class Work>
void run(const std::shared_ptr<kt::Promise>& promise, Work&& work) {
    std::optional<T> value;
    const char* code = ERR_FAILED;
    try {
        std::lock_guard<std::mutex> lock(gMutex);
        value.emplace(work());
    } catch (const Fail& fail) {
        code = fail.code;
    } catch (...) {
        code = ERR_FAILED;
    }
    try {
        if (!value) {
            promise->reject(std::string(code));
        } else if constexpr (std::is_same_v<T, Done>) {
            promise->resolve();
        } else {
            promise->resolve(std::move(*value));
        }
    } catch (...) {
    }
}

}  // namespace

namespace myTM {

StationBreakKeystore::StationBreakKeystore() : TM_API_NAMESPACE::KeplerTurboModule("StationBreakKeystore") {}

void StationBreakKeystore::aggregateMethods(
    TM_API_NAMESPACE::MethodAggregator<TM_API_NAMESPACE::KeplerTurboModule>& methodAggregator) const noexcept {
    methodAggregator.addMethod("available", 0, &StationBreakKeystore::available);
    methodAggregator.addMethod("seal", 2, &StationBreakKeystore::seal);
    methodAggregator.addMethod("open", 3, &StationBreakKeystore::open);
    methodAggregator.addMethod("deleteKey", 0, &StationBreakKeystore::deleteKey);
}

TM_API_NAMESPACE::Promise StationBreakKeystore::available() {
    return kt::Promise([](std::shared_ptr<kt::Promise> promise) {
        run<kt::JSObject>(promise, [] { return doAvailable(); });
    });
}

TM_API_NAMESPACE::Promise StationBreakKeystore::seal(std::string plainB64, std::string aadB64) {
    return kt::Promise([plainB64 = std::move(plainB64), aadB64 = std::move(aadB64)](
                           std::shared_ptr<kt::Promise> promise) mutable {
        WipeString wipePlain{plainB64};
        run<kt::JSObject>(promise, [&] { return doSeal(plainB64, aadB64); });
    });
}

TM_API_NAMESPACE::Promise StationBreakKeystore::open(std::string ivB64, std::string ctB64, std::string aadB64) {
    return kt::Promise([ivB64 = std::move(ivB64), ctB64 = std::move(ctB64), aadB64 = std::move(aadB64)](
                           std::shared_ptr<kt::Promise> promise) {
        run<std::string>(promise, [&] { return doOpen(ivB64, ctB64, aadB64); });
    });
}

TM_API_NAMESPACE::Promise StationBreakKeystore::deleteKey() {
    return kt::Promise([](std::shared_ptr<kt::Promise> promise) {
        run<Done>(promise, [] { return doDeleteKey(); });
    });
}

}  // namespace myTM
