#ifndef KEYSTORESPIKE_H
#define KEYSTORESPIKE_H

#include "Kepler/turbomodule/KeplerTurboModule.h"
#include <apmf/apmf_base.h>
#include <apmf/ptr.h>
#include <apmf/process.h>
#include <string>

#define TM_API_NAMESPACE com::amazon::kepler::turbomodule

namespace myTM {
    // All methods return a JSON string (all values are base64 / simple tokens).
    class KeystoreSpike: public TM_API_NAMESPACE::KeplerTurboModule {
    public:
        KeystoreSpike();
        void aggregateMethods(TM_API_NAMESPACE::MethodAggregator<TM_API_NAMESPACE::KeplerTurboModule>& methodAggregator) const noexcept;

        std::string ensureKey(std::string name);
        std::string seal(std::string name, std::string plaintextB64, std::string aadB64);
        std::string open(std::string name, std::string ivB64, std::string ctB64, std::string aadB64);
        std::string removeKey(std::string name);
    };
}
#endif  // KEYSTORESPIKE_H
