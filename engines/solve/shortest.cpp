// Shortest wins above the databases: does ATTACKER win within N half-moves, and what is the least N? Depth-first
// proof-number search (Nagai 2002) shared by threads, with the number of half-moves left as a bound. The bound makes
// the graph acyclic, so no answer rests on a repetition. Databases and rules are those of the builder (tbgen.cpp).
// usage: shortest STORE PIECES ATTACKER(0 white, 1 black) MIB THREADS SECONDS FEN
//   WITHIN n     a win within n half-moves, which may not be the shortest (the time ran out before the last check)
//   NONE n       there is no win within n half-moves
//   SHORTEST n   the shortest win takes n half-moves against the longest defence
//   MOVE a-b FEN one move of such a line and the position after it (x for a capture)
#define main tbgen_main
#include "tbgen.cpp"
#undef main
#include <cinttypes>
#include <atomic>
#include <chrono>
#include <thread>
#include "sysmem.hpp"
using u32 = std::uint32_t; using u64 = std::uint64_t;
constexpr u32 OO = 1u << 24;
u64 mixer(u64 h) { h ^= h >> 32; h *= 0xd6e8feb86659fd93ull; h ^= h >> 32; h *= 0xd6e8feb86659fd93ull; return h ^ (h >> 32); }
struct Hk { u64 a, b; };
Hk key(Pos const& p)
{
        u64 m[2], k[2];
        for (int s : { 0, 1 }) { m[s] = u64(block_bits(p.m[s], 0)); k[s] = u64(block_bits(p.k[s], 0)); }
        u64 x = mixer(m[0] + 0x517cc1b727220a95ull) ^ m[1], y = mixer(k[0] + 0x2545F4914F6CDD1Dull) ^ k[1], z = u64(p.stm);
        for (int s : { 0, 1 }) z = z << 9 | u64(p.streak.king(s) * 4 + p.streak.moves(s));
        return { mixer(mixer(mixer(x + 0x9E3779B97F4A7C15ull) ^ y) + z), mixer(mixer(mixer(y ^ 0xC2B2AE3D27D4EB4Full) + x) ^ (z * 0x9E3779B97F4A7C15ull)) };
}
// Two tables of two words an entry, the first word xor the second, so that a torn entry is not taken for another's.
// numbers: pn and dn of a position with so many half-moves left. bounds: of a position, the least number of half-moves in
// which it is known to be won (hi) and the largest in which it is known not to be (lo).
struct Slot { std::atomic<u64> check, data; };
Slot* numbers; Slot* bounds; u64 n_numbers, n_bounds;
constexpr int WAYS = 4;
Slot* at(Slot* t, u64 n, u64 h) { return t + u64((static_cast<unsigned __int128>(h) * n) >> 64) * WAYS; }
bool get(Slot* t, u64 n, u64 h, u64 tag, u64& d)
{
        Slot* e = at(t, n, h);
        for (int i = 0; i < WAYS; ++i) { u64 const x = e[i].data.load(std::memory_order_relaxed); if ((e[i].check.load(std::memory_order_relaxed) ^ x) == tag) { d = x; return true; } }
        return false;
}
// worth: the top bytes of data; the entry of least worth makes room
void put(Slot* t, u64 n, u64 h, u64 tag, u64 d)
{
        Slot* e = at(t, n, h); int best = 0; u64 least = ~u64(0);
        for (int i = 0; i < WAYS; ++i) {
                u64 const x = e[i].data.load(std::memory_order_relaxed);
                if ((e[i].check.load(std::memory_order_relaxed) ^ x) == tag) { best = i; break; }
                if (u64 const w = x >> 56; w < least) { least = w; best = i; }
        }
        e[best].data.store(d, std::memory_order_relaxed); e[best].check.store(tag ^ d, std::memory_order_relaxed);
}
constexpr int NEVER = 0xFFFF;
struct Bound { int lo = -1, hi = NEVER; };
Bound bound_of(Hk k) { u64 d; return get(bounds, n_bounds, k.a, k.b, d) ? Bound{ int(d & 0xFFFF) - 1, int(d >> 16 & 0xFFFF) } : Bound{}; }
void learn(Hk k, int rem, bool won, u64 work)
{
        Bound b = bound_of(k);
        if (won) b.hi = std::min(b.hi, rem); else b.lo = std::max(b.lo, rem);
        u64 const w = std::min<u64>(std::bit_width(work), 63);
        put(bounds, n_bounds, k.a, k.b, w << 56 | u64(b.hi) << 16 | u64(b.lo + 1));
}
struct Val { u32 pn, dn; };
Val const WON{ 0, OO }, NOT{ OO, 0 };
bool number(Hk k, int rem, Val& v)
{
        u64 d; u64 const h = k.a ^ mixer(u64(rem) + 1), tag = k.b ^ mixer(u64(rem) + 77);
        if (!get(numbers, n_numbers, h, tag, d)) return false;
        v = { u32(d & 0xFFFFFF), u32(d >> 24 & 0xFFFFFF) }; return true;
}
void keep(Hk k, int rem, Val v, u64 work)
{
        u64 const h = k.a ^ mixer(u64(rem) + 1), tag = k.b ^ mixer(u64(rem) + 77);
        put(numbers, n_numbers, h, tag, std::min<u64>(std::bit_width(work), 63) << 56 | u64(v.dn) << 24 | u64(v.pn));
}
constexpr std::size_t BUSY = 1 << 20;
std::array<std::atomic<std::uint8_t>, BUSY> busy;
std::atomic<std::uint8_t>& busy_of(Hk k) { return busy[k.b >> 44]; }

int attacker, n_db; std::atomic<bool> stop{ false }, late{ false }; std::atomic<u64> nodes{ 0 };
bool gone(Pos const& p) { return (p.m[p.stm] | p.k[p.stm]).empty(); }
// the half-moves in which the attacker wins a position of the databases; NEVER: not won
int db_plies(Pos const& p)
{
        auto const v = probe(p); int const w = wdl_of(v);
        return (p.stm == attacker ? w : -w) == 2 ? int(shown_plies(plies(v))) : NEVER;
}
struct Child { Pos p; Hk k; Val v; bool fixed; };
struct Thread {
        u64 mine = 0; unsigned id = 0;
        static int material(Pos const& p, int s) { return 2 * int(p.m[s].size()) + 5 * int(p.k[s].size()); }
        static Val guess(Pos const& p, std::vector<Move> const& ms, int rem)
        {
                Pos q = p; std::vector<Move> n = ms;
                for (int i = 0; i < 6 && !n.empty() && !n[0].captured.empty(); ++i) { q = n[0].next; if (gone(q)) break; n = ludi_moves::moves(q); }
                double const a = (material(q, attacker) - material(q, 1 - attacker)) / 2.0;
                double const total = (material(q, 0) + material(q, 1)) / 2.0;
                double const f = std::exp(std::clamp(a * (1 + 6 / (total + 2)) / 4.0 * 2, -7.0, 7.0));
                double const n0 = double(ms.size());
                double const pn = 8 / f * (p.stm == attacker ? 1 : n0), dn = 8 * f * (p.stm == attacker ? n0 : 1);
                return { u32(std::clamp(pn, 1.0, 1e6)), u32(std::clamp(dn, 1.0, 1e6)) };
        }
        // the value of a position with rem half-moves left, on first sight
        static bool settled(Pos const& p, Hk k, int rem, Val& v)
        {
                if (gone(p)) { v = p.stm != attacker ? WON : NOT; return true; }
                if (int(p.occ().size()) <= n_db) { v = db_plies(p) <= rem ? WON : NOT; return true; }
                if (rem <= 0) { v = ludi_moves::moves(p).empty() && p.stm != attacker ? WON : NOT; return true; }
                Bound const b = bound_of(k);
                if (b.hi <= rem) { v = WON; return true; }
                if (b.lo >= rem) { v = NOT; return true; }
                return false;
        }
        void look(Child& c, int rem)
        {
                c.fixed = settled(c.p, c.k, rem, c.v);
                if (c.fixed || number(c.k, rem, c.v)) return;
                auto const ms = ludi_moves::moves(c.p);
                if (ms.empty()) { c.v = c.p.stm != attacker ? WON : NOT; c.fixed = true; return; }
                c.v = guess(c.p, ms, rem);
        }
        Val search(Pos const& p, Hk k, int rem, u32 tp, u32 td)
        {
                ++mine; if ((mine & 1023) == 0) nodes += 1024;
                u64 const before = mine;
                bool const any = p.stm == attacker;
                auto& b = busy_of(k); ++b;
                std::vector<Child> cs;
                ludi_moves::for_each_move(p, [&](Move const& mv) { cs.push_back({ mv.next, key(mv.next), {}, false }); return true; });
                Val r = any ? NOT : WON;                                    // no move: the side to move has lost
                for (auto& c : cs) look(c, rem - 1);
                bool first = true;
                while (!cs.empty()) {
                        u32 best = OO, most = 0; int open = 0, undecided = 0;
                        for (auto& c : cs) {
                                if (!c.fixed && !first) { Val v; if (settled(c.p, c.k, rem - 1, v)) c.v = v, c.fixed = true; else if (number(c.k, rem - 1, v)) c.v = v; }
                                u32 const phi = any ? c.v.pn : c.v.dn, dl = any ? c.v.dn : c.v.pn;
                                best = std::min(best, phi);
                                if (dl == OO) ++open; else if (dl) { most = std::max(most, dl); ++undecided; }
                        }
                        first = false;
                        u32 const d = open ? OO : undecided ? std::min(OO - 1, most + u32(undecided - 1)) : 0;
                        r = any ? Val{ best, d } : Val{ d, best };
                        if (r.pn >= tp || r.dn >= td || r.pn == 0 || r.dn == 0 || stop.load(std::memory_order_relaxed)) break;
                        int pick = -1; double least = 1e30; u32 second = OO;
                        for (int i = 0; i < int(cs.size()); ++i) {
                                u32 const phi = any ? cs[std::size_t(i)].v.pn : cs[std::size_t(i)].v.dn;
                                if (phi == OO || phi == 0) continue;
                                double const x = phi * (1.0 + busy_of(cs[std::size_t(i)].k).load(std::memory_order_relaxed)) + (id ? double((mixer(cs[std::size_t(i)].k.a + id) & 7)) * 0.01 : 0);
                                if (x < least) { least = x; pick = i; }
                        }
                        for (int i = 0; i < int(cs.size()); ++i) if (i != pick) second = std::min(second, any ? cs[std::size_t(i)].v.pn : cs[std::size_t(i)].v.dn);
                        Child& c = cs[std::size_t(pick)];
                        u32 const phi = any ? c.v.pn : c.v.dn, dl = any ? c.v.dn : c.v.pn, tphi = any ? tp : td, tdl = any ? td : tp;
                        u32 const np = std::max(phi + 1, std::min(tphi, second == OO ? OO : u32(std::min<double>(OO - 1, second * 1.25 + 1))));
                        u32 const nd = tdl == OO ? OO : std::max(dl + 1, tdl - std::min(tdl, u32(undecided - 1)));
                        c.v = search(c.p, c.k, rem - 1, any ? np : nd, any ? nd : np);
                }
                --b;
                if (r.pn == 0 || r.dn == 0) learn(k, rem, r.pn == 0, mine - before + 1);
                else keep(k, rem, r, mine - before + 1);
                return r;
        }
};

int threads; std::chrono::steady_clock::time_point deadline;
// 1: won within rem half-moves, 0: not, -1: out of time
int within(Pos const& root, int rem)
{
        Hk const k = key(root); Val v;
        if (Thread::settled(root, k, rem, v)) return v.pn == 0;
        stop = late.load(); for (auto& b : busy) b = 0;
        std::atomic<int> left{ threads }, answer{ -1 }; std::vector<std::thread> ts;
        for (int me = 0; me < threads; ++me) ts.emplace_back([&, me] {
                Thread t; t.id = unsigned(me); Val const x = t.search(root, k, rem, OO, OO); nodes += t.mine & 1023;
                if (x.pn == 0 || x.dn == 0) { answer = x.pn == 0; stop = true; }
                --left;
        });
        while (left > 0) { std::this_thread::sleep_for(std::chrono::milliseconds(2)); if (std::chrono::steady_clock::now() > deadline) late = stop = true; }
        for (auto& t : ts) t.join();
        return answer;
}
// the shortest win from p, which is known to take at most `most` half-moves; -1: out of time
int shortest(Pos const& p, int most)
{
        if (int(p.occ().size()) <= n_db) return db_plies(p);
        if (ludi_moves::moves(p).empty()) return 0;
        for (int n = most % 2; n < most; n += 2) { int const w = within(p, n); if (w < 0) return -1; if (w) return n; }
        return most;
}

int main(int argc, char** argv)
{
        if (argc != 8) return 2;
        init_tables(); init_cc(); g_metric = Metric::dtm; g_granularity = Granularity::material;
        n_db = std::atoi(argv[2]); open_store(argv[1], n_db); g_dir = argv[1]; g_frozen = true;
        attacker = std::atoi(argv[3]);
        u64 const mib = std::strtoull(argv[4], nullptr, 10);
        n_numbers = (mib << 20) / 2 / (WAYS * sizeof(Slot)); n_bounds = n_numbers;
        numbers = static_cast<Slot*>(sysmem::zeroed(n_numbers * WAYS * sizeof(Slot)));
        bounds = static_cast<Slot*>(sysmem::zeroed(n_bounds * WAYS * sizeof(Slot)));
        threads = std::max(1, std::atoi(argv[5]));
        double const secs = std::atof(argv[6]);
        sysmem::stay_awake();
        auto const t0 = std::chrono::steady_clock::now(); auto const gone_by = [&] { return std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count(); };
        deadline = t0 + std::chrono::milliseconds(long(secs * 1000));
        Pos root; if (!parse_fen(argv[7], root)) return 2;
        // the winner's own moves make the number odd, else even
        int n = root.stm == attacker ? 1 : 0, found = -1;
        // The lengths go up by 4, and when a win is found the length passed over is looked at as well (STEP=2: one by one)
        int const step = std::getenv("STEP") && std::atoi(std::getenv("STEP")) == 2 ? 2 : 4;
        bool proven = true;
        auto const none = [&](int m) { std::printf("NONE %d  %.1f s %" PRIu64 " nodes\n", m, gone_by(), nodes.load()); std::fflush(stdout); };
        for (int const n0 = n; n < 400; n += step) {
                int w = within(root, n);
                if (w < 0) { std::puts("OUT OF TIME"); return 0; }
                if (!w) { none(n); continue; }
                found = n;
                if (step == 4 && n - 2 >= n0) {
                        std::printf("WIN %d  %.1f s\n", n, gone_by()); std::fflush(stdout);
                        w = within(root, n - 2);
                        if (w < 0) proven = false;   // a win within n is known, if not the shortest
                        else if (w) found = n - 2; else none(n - 2);
                }
                break;
        }
        if (found < 0) { std::puts("NOT FOUND"); return 0; }
        std::printf("%s %d  %.1f s %" PRIu64 " nodes\n", proven ? "SHORTEST" : "WITHIN", found, gone_by(), nodes.load()); std::fflush(stdout);
        // the line: the attacker takes the quickest move, the defender the one that holds out longest
        deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(long(secs * 1000)); late = false;
        Pos p = root;
        for (int left = found; left > 0; --left) {
                auto const ms = ludi_moves::moves(p);
                Move const* pick = nullptr; int longest = -1;
                for (auto const& m : ms) {
                        if (p.stm == attacker) { int const w = within(m.next, left - 1); if (w < 0) break; if (w) { pick = &m; break; } }
                        else {
                                if (ms.size() == 1) { pick = &m; break; }
                                // the reply that is not lost sooner than this
                                int const w = int(m.next.occ().size()) <= n_db ? int(db_plies(m.next) <= left - 3) : left >= 3 ? within(m.next, left - 3) : int(gone(m.next) || ludi_moves::moves(m.next).empty());
                                if (w < 0) break;
                                if (!w) { pick = &m; break; }
                                int const s = shortest(m.next, left - 3);
                                if (s > longest) longest = s, pick = &m;
                        }
                }
                if (!pick) { std::puts("OUT OF TIME"); return 0; }
                std::printf("MOVE %d%s%d %s\n", pick->from + 1, pick->next.occ().size() < p.occ().size() ? "x" : "-", pick->to + 1, fen_of(pick->next).c_str()); std::fflush(stdout);
                p = pick->next;
        }
        std::puts("END");
        return 0;
}
