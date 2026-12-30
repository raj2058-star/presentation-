cmake_minimum_required(VERSION 3.22)
project(gksai LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# llama.cpp (MIT licence), one fixed release. GKS_LLAMA_SRC can point to a copy that is already on this computer.
include(FetchContent)
if(GKS_LLAMA_SRC)
  FetchContent_Declare(llama SOURCE_DIR ${GKS_LLAMA_SRC})
else()
  FetchContent_Declare(llama
    URL https://github.com/ggml-org/llama.cpp/archive/refs/tags/b13816.tar.gz
    URL_HASH SHA256=b92935c2ec1e920b4ba0a0810ce086f0ae1fb98a37fcecf91834ae4a566b258a)
endif()

set(BUILD_SHARED_LIBS ON CACHE BOOL "" FORCE)
foreach(off LLAMA_BUILD_COMMON LLAMA_BUILD_TESTS LLAMA_BUILD_TOOLS LLAMA_BUILD_EXAMPLES LLAMA_BUILD_SERVER LLAMA_BUILD_APP LLAMA_BUILD_UI LLAMA_OPENSSL GGML_NATIVE GGML_LLAMAFILE GGML_OPENMP)
  set(${off} OFF CACHE BOOL "" FORCE)
endforeach()
# One processor library per phone generation. The fastest one the phone supports is chosen when the app starts.
set(GGML_BACKEND_DL ON CACHE BOOL "" FORCE)
if(ANDROID_ABI STREQUAL "armeabi-v7a")
  # Old 32-bit phones get one plain library.
  set(GGML_CPU_ALL_VARIANTS OFF CACHE BOOL "" FORCE)
  set(GGML_CPU_ARM_ARCH "armv7-a+fp" CACHE STRING "" FORCE)
else()
  set(GGML_CPU_ALL_VARIANTS ON CACHE BOOL "" FORCE)
endif()
FetchContent_MakeAvailable(llama)

add_library(gksai SHARED gksai.cpp)
target_link_libraries(gksai PRIVATE llama ggml log)
target_link_options(gksai PRIVATE -Wl,-z,max-page-size=16384)
