// reads "hubpos|wolf|depth", prints perft with Scan's own rules
#include <iostream>
#include <sstream>
#include "bit.hpp"
#include "common.hpp"
#include "fen.hpp"
#include "gen.hpp"
#include "hash.hpp"
#include "list.hpp"
#include "move.hpp"
#include "pos.hpp"
#include "var.hpp"
#include "bb_index.hpp"
static uint64 perft(const Pos&p,int d){ List l; gen_moves(l,p); if(d<=1) return l.size(); uint64 n=0; for(int i=0;i<l.size();i++) n+=perft(p.succ(l[i]),d-1); return n; }
int main(){ bit::init();hash::init();pos::init();var::init(); var::set("variant","frisian");var::update(); bit::init();
 std::string s; while(std::getline(std::cin,s)){ size_t a=s.find('|'),b=s.rfind('|'); Pos p=pos_from_hub(s.substr(0,a)); std::string w=s.substr(a+1,b-a-1); if(!w.empty()) pos::wolf_from_hub(w,p); std::cout<<perft(p,atoi(s.c_str()+b+1))<<"\n"; } }
