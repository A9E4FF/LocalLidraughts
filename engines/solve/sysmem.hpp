// Zeroed memory that is only paged in when touched, for solve10 on Linux and on Windows.
#pragma once
#include <cstddef>
#include <cstdio>
#include <cstdlib>
#ifdef _WIN32
#include <windows.h>
#else
#include <sys/mman.h>
#include <fcntl.h>
#include <unistd.h>
#endif
namespace sysmem {
#ifdef _WIN32
inline void* zeroed(std::size_t bytes)
{
        void* p = VirtualAlloc(nullptr, bytes, MEM_RESERVE | MEM_COMMIT, PAGE_READWRITE);
        if (!p) { std::fprintf(stderr, "no memory for %zu bytes\n", bytes); std::exit(2); }
        return p;
}
inline void release(void* p, std::size_t) { VirtualFree(p, 0, MEM_RELEASE); }
inline void* file_table(char const*, std::size_t) { std::fputs("TABLE is not supported\n", stderr); std::exit(2); }
inline void stay_awake() { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED); }
#else
inline void* zeroed(std::size_t bytes)
{
        void* p = mmap(nullptr, bytes, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0);
        if (p == MAP_FAILED) { std::perror("memory"); std::exit(2); }
        return p;
}
inline void release(void* p, std::size_t bytes) { munmap(p, bytes); }
inline void* file_table(char const*, std::size_t) { std::fputs("TABLE is not supported\n", stderr); std::exit(2); }
inline void stay_awake() {}
#endif
inline void large_pages_hint(void*, std::size_t) {}
}
