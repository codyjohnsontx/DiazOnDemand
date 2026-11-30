"""Arithmetic behind mux-launch-cost.md. Rates are the first-tier 1080p basic
pay-as-you-go rates from https://www.mux.com/docs/pricing/overview read 2026-11-29."""

ENCODE = 0.0          # basic quality: input is free
STORAGE = 0.0030      # $/min/month, 1080p basic/plus, first 50,000 min
DELIVERY = 0.0010     # $/min, 1080p basic/plus, first 500,000 min
FREE_DELIVERY = 100_000
CREDIT = 20.0

LESSON_MIN = 8


def course(lessons, members_list, repeats=(1.0, 1.5)):
    minutes = lessons * LESSON_MIN
    print(f"\n== {lessons} lessons x {LESSON_MIN} min = {minutes} stored minutes ==")
    print(f"encoding: {minutes} x ${ENCODE} = ${minutes * ENCODE:.3f} (one time)")
    storage = minutes * STORAGE
    print(f"storage : {minutes} x ${STORAGE} = ${storage:.3f} / month")
    for r in repeats:
        for m in members_list:
            delivered = m * minutes * r
            billable = max(0, delivered - FREE_DELIVERY)
            cost = billable * DELIVERY
            list_value = delivered * DELIVERY
            total = storage + cost
            after_credit = max(0, total - CREDIT)
            print(
                f"repeat {r:>3}x members {m:>3}: delivered {delivered:>9,.0f} min"
                f" | list ${list_value:>6.2f} | billable after free {billable:>7,.0f} min = ${cost:.2f}"
                f" | storage+delivery ${total:.2f} | after $20 credit ${after_credit:.2f}"
            )


course(8, [50, 150, 300])
course(24, [50, 150, 300])

print("\n== sensitivity: where the 100,000 free delivery minutes run out ==")
for lessons in (8, 24):
    minutes = lessons * LESSON_MIN
    print(f"{lessons} lessons: {FREE_DELIVERY / minutes:,.0f} full end-to-end passes per month")
    for r in (1.5, 2.0, 3.0):
        print(f"  at {r}x repeats: {FREE_DELIVERY / (minutes * r):,.0f} members")

print("\n== three courses, 300 members, 2.0x and 3.0x ==")
course(24, [300], repeats=(2.0, 3.0))

print("\n== if the account default were plus instead of basic ==")
for lessons in (8, 24):
    minutes = lessons * LESSON_MIN
    print(f"{lessons} lessons: encoding {minutes} x $0.03125 = ${minutes * 0.03125:.2f} one time; storage unchanged")

print("\n== replaced assets left in Mux, per 8-minute asset ==")
for label, rate in (("full rate", 0.0030), ("Infrequent (30+ days unplayed, 40% off)", 0.0018), ("Cold (90+ days unplayed, 60% off)", 0.0012)):
    print(f"  {label}: 8 x ${rate} = ${8 * rate:.4f} / month; 24 such assets = ${24 * 8 * rate:.3f} / month")

print("\n== Robots premium captions (500 units/min, 100,000 free units/month) ==")
for lessons in (8, 24):
    minutes = lessons * LESSON_MIN
    units = minutes * 500
    print(f"{lessons} lessons: {minutes} min x 500 = {units:,} units; list ${minutes * 0.005:.2f}; over free allowance: {max(0, units - 100_000):,} units")
