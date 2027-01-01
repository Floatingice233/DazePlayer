cmake_minimum_required(VERSION 3.22.1)
project(tingmuni LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

add_library(tingmuni SHARED native-lib.cpp)

include_directories(${CMAKE_SOURCE_DIR}/node/include/node)

add_library(node SHARED IMPORTED)
set_target_properties(node PROPERTIES
    IMPORTED_LOCATION ${CMAKE_SOURCE_DIR}/../jniLibs/${ANDROID_ABI}/libnode.so)

find_library(log-lib log)

target_link_libraries(tingmuni node ${log-lib} android)
target_link_options(tingmuni PRIVATE "-Wl,-z,max-page-size=16384")
