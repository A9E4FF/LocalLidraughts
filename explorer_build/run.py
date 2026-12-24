import zipfile, subprocess, sys
z = zipfile.ZipFile(sys.argv[1]); n = z.infolist()[0]
p = subprocess.Popen(['node', '--max-old-space-size=3000', 'build_intl.cjs', sys.argv[2], sys.argv[3]], stdin=subprocess.PIPE)
import os
tee = open(os.path.join(sys.argv[2], 'games.pdn'), 'wb') if os.environ.get('TEE') else None
LIM = int(sys.argv[4]) if len(sys.argv) > 4 else 1 << 62
done = 0
with z.open(n) as f:
    while True:
        b = f.read(1 << 20)
        if not b or done > LIM: break
        done += len(b)
        p.stdin.write(b)
        if tee: tee.write(b)
p.stdin.close(); p.wait()
