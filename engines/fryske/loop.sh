#!/bin/bash
# loop.sh FIRST LAST POSITIONS NODES : each round plays games with the last network and trains the next
cd /home/user/w
for g in $(seq $1 $2); do
  net=; [ $g -gt 0 ] && net=net=nets/n$g.bin
  ./f0 selfplay data/r$g.bin positions=$3 nodes=$4 seed=$((100+g)) $net
  files=; for i in $(seq $((g>3?g-3:0)) $g); do files="$files data/r$i.bin"; done
  [ $g -ge 3 ] && files=${files/data\/r0.bin/}
  ./f0 train nets/n$((g+1)).bin $files millions=80 seed=$g
  prev=nodes=5000; [ $g -gt 0 ] && prev=$prev,$net
  ./f0 match nodes=5000,net=nets/n$((g+1)).bin $prev book.tsv pairs=250
  ./f0 match ms=20,net=nets/n$((g+1)).bin hub=/home/user/w/scan/scan_linux,ms=20 book.tsv pairs=60
done
