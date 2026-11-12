#
# Copyright (c) 2025 Amazon.com, Inc. or its affiliates.  All rights reserved.
# PROPRIETARY/CONFIDENTIAL. USE IS SUBJECT TO LICENSE TERMS.
#
cmake_minimum_required(VERSION 3.22)

project(KeystoreSpike
        VERSION 1.0
        LANGUAGES CXX C)

set(CMAKE_MODULE_PATH ${CMAKE_BINARY_DIR} ${CMAKE_MODULE_PATH})
set(CMAKE_PREFIX_PATH ${CMAKE_BINARY_DIR} ${CMAKE_PREFIX_PATH})

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

set(HEADERS
  kepler/turbo-modules/KeystoreSpike.h
)
set(SOURCES
    kepler/turbo-modules/KeystoreSpike.cpp
    kepler/AutoLinkInit.cpp
)

find_package(Apmf REQUIRED)
find_package(Kepler REQUIRED)
find_package(turbomoduleAPI CONFIG REQUIRED)

kepler_add_idl_import_library(
  idl_pkg
  PACKAGES
  com.amazon.kepler.keystore
  com.amazon.kepler.crypto
  com.amazon.kepler.security
  com.amazon.apmf
)

kepler_add_turbo_module_library(KeystoreSpike SHARED ${HEADERS} ${SOURCES})

target_link_libraries(KeystoreSpike PRIVATE idl_pkg)

install(TARGETS KeystoreSpike)
