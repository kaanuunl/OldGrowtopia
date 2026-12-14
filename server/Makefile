# Keep release/debug objects separate: changing optimisation must not silently
# reuse the old unoptimised object files or precompiled header.
BUILD_MODE ?= release
build_dir := build/$(BUILD_MODE)
flags := -std=c++20 -MMD -MP
ifeq ($(BUILD_MODE),release)
flags += -O2 -g1 -fno-omit-frame-pointer
else ifeq ($(BUILD_MODE),debug)
flags += -Og -g
else ifeq ($(BUILD_MODE),sanitize)
# Fuzzing build (scripts/loadtest/fuzz.Dockerfile): memory errors, undefined behaviour and
# out-of-range container access abort with a report instead of corrupting memory silently.
flags += -O1 -g -fno-omit-frame-pointer -fsanitize=address,undefined -fno-sanitize-recover=undefined -D_GLIBCXX_ASSERTIONS
ldflags := -fsanitize=address,undefined
else
$(error BUILD_MODE must be release, debug or sanitize)
endif
includes := -I$(build_dir)/include -Iinclude
libraries := -L./include/enet/lib -L./include/mysql/lib -lssl -lcrypto -lmariadb

binary := main.out
ifeq ($(OS),Windows_NT)
libraries += -lenet_32 -lws2_32 -lwinmm
binary := main.exe
else # linux
libraries += -lenet
endif

all: $(binary)

sources := main.cpp $(shell find include -type f -name '*.cpp' 2>/dev/null)
objects := $(sources:%.cpp=$(build_dir)/%.o)

$(binary): $(objects)
	g++ $(ldflags) $(objects) -o $@ $(libraries)

pch_hpp := include/pch.hpp
pch_gch := $(build_dir)/include/pch.hpp.gch

$(pch_gch): $(pch_hpp)
	@mkdir -p $(dir $@)
	@cp $< $(patsubst %.gch,%,$@)
	g++ $(flags) $(includes) -x c++-header $< -o $@

$(build_dir)/%.o: %.cpp $(pch_gch)
	@mkdir -p $(dir $@)
	g++ $(flags) $(includes) -include pch.hpp -c $< -o $@

-include $(objects:.o=.d)
-include $(pch_gch:.gch=.d)

.PHONY : all clean
clean :
	-rm -rf build $(binary)
