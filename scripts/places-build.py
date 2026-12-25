"""착한가격업소 CSV + geo.json → server/seed/places.json
사용: python3 scripts/places-build.py <자료 폴더> <기준일 YYYY-MM-DD> [출력 파일]
자료 폴더에는 g_15172358.csv(착한가격업소)와 places-geo.py 가 만든 geo.json 이 있어야 한다."""
import csv, json, os, re, sys

if len(sys.argv) < 3: sys.exit(__doc__)
src, as_of = sys.argv[1], sys.argv[2]
out_path = sys.argv[3] if len(sys.argv) > 3 else os.path.join(os.path.dirname(__file__), '..', 'server', 'seed', 'places.json')
rows = list(csv.reader(open(os.path.join(src, 'g_15172358.csv'), encoding='utf-8-sig')))[1:]
geo = json.load(open(os.path.join(src, 'geo.json')))
if len(rows) != len(geo): sys.exit(f'줄 수가 달라요: CSV {len(rows)}, geo {len(geo)}. places-geo.py 를 다시 돌리세요')
sp = lambda v: re.sub(r'\s+', ' ', v)
out, no_menu = [], 0
for x, g in zip(rows, geo):
    x, menus = [v.strip() for v in x], []
    for j in range(9, 17, 2):  # 메뉴1·가격1 … 메뉴4·가격4
        won = re.sub(r'[^\d]', '', x[j + 1]) if x[j] else ''
        if won and 100 <= int(won) <= 1_000_000: menus.append([sp(x[j])[:30], int(won)])
    if not menus: no_menu += 1; continue
    out.append([x[0], x[1], x[4], x[5], sp(x[6]), menus, round(float(g[0]), 6) if g else None, round(float(g[1]), 6) if g else None,
                1 if g and g[2] == 'near' else 0, 1 if g and g[2] == 'exact' and g[3] else 0])
json.dump({'source': '행정안전부 착한가격업소 등록현황', 'as_of': as_of, 'geo': '소상공인시장진흥공단 상가(상권)정보 ' + as_of[:7],
           'cols': ['sido', 'sigungu', 'cat', 'name', 'addr', 'menus', 'lat', 'lng', 'near', 'open_ok'], 'rows': out},
          open(out_path, 'w'), ensure_ascii=False, separators=(',', ':'))
print(f'{len(out)}곳 저장, 메뉴·가격이 없어 뺀 곳 {no_menu}, 좌표 있는 곳 {sum(1 for o in out if o[6])}')
