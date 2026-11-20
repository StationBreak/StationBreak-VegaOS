/*
* Copyright (c) 2025 Amazon.com, Inc. or its affiliates. All Rights Reserved.
*
* PROPRIETARY/CONFIDENTIAL
* Use is subject to license terms.
*/
// From the SDK `idl-turbo-module` template, with the module name changed.
#include "turbo-modules/StationBreakKeystore.h"

#include <Kepler/turbomodule/KeplerTurboModuleRegistration.h>

extern "C" {
__attribute__((visibility("default"))) void
    autoLinkKeplerTurboModulesV1() noexcept {
        // Currently, the macro argument cannot be namespace-qualified.
        using namespace myTM;
        KEPLER_REGISTER_TURBO_MODULE(StationBreakKeystore);
 }
 }
