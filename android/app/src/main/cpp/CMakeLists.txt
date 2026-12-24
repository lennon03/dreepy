cmake_minimum_required(VERSION 3.22.1)
project(dreepy_usb LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Ours, not a copy: upstream's CMakeLists builds libusb statically and takes it from third_party/ or downloads it.
# libusb 1.0.27 (LGPL-2.1, vendored) is its own shared library here, so it can be replaced. Sources as upstream lists them.
set(U ${CMAKE_CURRENT_SOURCE_DIR}/libusb/libusb)
add_library(usb-1.0 SHARED
    ${U}/core.c ${U}/descriptor.c ${U}/hotplug.c ${U}/io.c ${U}/sync.c ${U}/strerror.c
    ${U}/os/events_posix.c ${U}/os/threads_posix.c ${U}/os/linux_usbfs.c ${U}/os/linux_netlink.c)
target_include_directories(usb-1.0 PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/libusb/android ${U}/os PUBLIC ${U})

# BitPerfect-Android-DAC's engine and JNI, unchanged (tools/sync-usb-upstream.sh)
set(B ${CMAKE_CURRENT_SOURCE_DIR}/upstream)
add_library(bitperfect_usb_audio SHARED
    ${B}/src/uac_parser.cpp ${B}/src/usb_iso_streamer.cpp ${B}/src/usb_dac_engine.cpp ${B}/src/jni_bridge.cpp)
target_include_directories(bitperfect_usb_audio PRIVATE ${B}/include)
target_compile_options(bitperfect_usb_audio PRIVATE -fvisibility=hidden -Wall -Wextra -Werror=return-type)

find_library(LOG log)
target_link_libraries(usb-1.0 PRIVATE ${LOG})
target_link_libraries(bitperfect_usb_audio PRIVATE usb-1.0 ${LOG})
# 16 KB memory pages (Android 15 on)
target_link_options(usb-1.0 PRIVATE "-Wl,-z,max-page-size=16384")
target_link_options(bitperfect_usb_audio PRIVATE "-Wl,-z,max-page-size=16384")
