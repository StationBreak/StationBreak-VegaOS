// SPDX-License-Identifier: GPL-3.0-or-later WITH AdditionRef-StationBreak-AppStore
//
// The native side of the session keystore (docs/design/secret-store.md section 5). The contract with the app lives
// in app/src/keystore/keystoreContract.ts; a Jest test greps this folder for the same version, method names and error
// codes, so the two cannot drift.
#ifndef STATIONBREAKKEYSTORE_H
#define STATIONBREAKKEYSTORE_H

#include "Kepler/turbomodule/KeplerTurboModule.h"
#include "Kepler/turbomodule/Promise.h"

#include <cstdint>
#include <string>

#define TM_API_NAMESPACE com::amazon::kepler::turbomodule

namespace myTM {

// Reported by available(). The app treats a module that reports another version as missing.
constexpr int32_t kContractVersion = 1;

class StationBreakKeystore : public TM_API_NAMESPACE::KeplerTurboModule {
public:
    StationBreakKeystore();
    void aggregateMethods(
        TM_API_NAMESPACE::MethodAggregator<TM_API_NAMESPACE::KeplerTurboModule>& methodAggregator) const noexcept;

    // Every method returns a Promise that resolves with the contract's value, or rejects with a message that is
    // exactly one of the fixed error codes (see the .cpp), and never anything else.
    TM_API_NAMESPACE::Promise available();
    TM_API_NAMESPACE::Promise seal(std::string plainB64, std::string aadB64);
    TM_API_NAMESPACE::Promise open(std::string ivB64, std::string ctB64, std::string aadB64);
    TM_API_NAMESPACE::Promise deleteKey();
};

}  // namespace myTM
#endif  // STATIONBREAKKEYSTORE_H
