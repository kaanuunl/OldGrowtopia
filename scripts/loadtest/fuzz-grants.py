"""Prints the SQL that gives every fuzz account (prefix + n, and its later lives prefix + n + "x" + k) gems and
twelve of the special blocks the fuzzer places, so that each life tries a different set.
usage: fuzz-grants.py <prefix> <bots> <lives>"""
import sys, random
PLACE = [2, 12, 20, 202, 204, 206, 242, 428, 610, 656, 658, 756, 758, 762, 1008, 1240, 1420, 1422, 1436, 1682, 2072, 2242, 2408, 2410, 2946, 2978, 3002, 3004, 3270, 3496, 3694, 3832,
         3898, 3938, 4296, 4322, 4426, 4802, 5000, 5638, 5814, 5958, 6016, 6286, 6946, 6948, 8196, 9640, 13200, 15546, 1796, 7188, 340, 5666, 4584, 3936, 4134, 3932, 3934, 4132, 1684, 1696, 10858, 11304, 1874, 1904, 362]
prefix, bots, lives = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
rnd = random.Random(prefix)
rows = []
for n in range(bots):
    for k in range(lives + 1):
        name = f"{prefix}{n}" + (f"x{k}" if k else "")
        rows.append(f"('{name}', 500000, 242, 5, 'fuzz', UNIX_TIMESTAMP(), 'fuzz:{name}:g')")
        for item in rnd.sample(PLACE, 12):
            rows.append(f"('{name}', 0, {item}, {rnd.choice([1, 3, 20])}, 'fuzz', UNIX_TIMESTAMP(), 'fuzz:{name}:{item}')")
print("INSERT IGNORE INTO grant_queue (growid, gems, item_id, item_count, reason, created_at, ref) VALUES\n" + ",\n".join(rows) + ";")
