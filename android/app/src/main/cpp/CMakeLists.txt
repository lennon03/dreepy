cmake_minimum_required(VERSION 3.22.1)
project(dreepy_usb LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# libusb 1.0.27 (LGPL-2.1, vendored): its own shared library, so it can be replaced. Sources as in its android/jni/libusb.mk.
set(U ${CMAKE_CURRENT_SOURCE_DIR}/libusb/libusb)
add_library(usb-1.0 SHARED
    ${U}/core.c ${U}/descriptor.c ${U}/hotplug.c ${U}/io.c ${U}/sync.c ${U}/strerror.c
    ${U}/os/events_posix.c ${U}/os/threads_posix.c ${U}/os/linux_usbfs.c ${U}/os/linux_netlink.c)
target_include_directories(usb-1.0 PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/libusb/android ${U}/os PUBLIC ${U})

# our driver for a USB DAC: the engine copied from BitPerfect-Android-DAC (engine/) and its JNI
add_library(dreepyusb SHARED jni.cpp engine/uac_parser.cpp engine/usb_iso_streamer.cpp engine/usb_dac_engine.cpp)
target_include_directories(dreepyusb PRIVATE engine)
target_compile_options(dreepyusb PRIVATE -fvisibility=hidden -Wall -Wextra -Werror=return-type)

find_library(LOG log)
target_link_libraries(usb-1.0 PRIVATE ${LOG})
target_link_libraries(dreepyusb PRIVATE usb-1.0 ${LOG})
# 16 KB memory pages (Android 15 on)
target_link_options(usb-1.0 PRIVATE "-Wl,-z,max-page-size=16384")
target_link_options(dreepyusb PRIVATE "-Wl,-z,max-page-size=16384")
