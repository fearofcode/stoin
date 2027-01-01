"""Find large compatible sets of chords, then assign the words to them."""
import random

from layout import LEFT_CHORDS, RIGHT_CHORDS, check

INF = 10**9


def count(mask):
    return mask.bit_count() if hasattr(int, "bit_count") else bin(mask).count("1")


def assignment(cost):
    """Rectangular Hungarian algorithm. Rows are words, columns are chords."""
    n, m = len(cost), len(cost[0])
    if m < n:
        return None
    u, v = [0] * (n + 1), [0] * (m + 1)
    owner, prev = [0] * (m + 1), [0] * (m + 1)
    for i in range(1, n + 1):
        owner[0] = i
        j = 0
        seen, slack = [False] * (m + 1), [INF] * (m + 1)
        while owner[j]:
            seen[j] = True
            row = owner[j]
            delta = INF
            for k in range(1, m + 1):
                if seen[k]:
                    continue
                diff = cost[row - 1][k - 1] - u[row] - v[k]
                if diff < slack[k]:
                    slack[k], prev[k] = diff, j
                if slack[k] < delta:
                    delta, target = slack[k], k
            if delta == INF:
                return None
            for k in range(m + 1):
                if seen[k]:
                    u[owner[k]] += delta
                    v[k] -= delta
                else:
                    slack[k] -= delta
            j = target
        while j:
            owner[j], j = owner[prev[j]], prev[j]
    chosen = [0] * n
    for j in range(1, m + 1):
        if owner[j]:
            chosen[owner[j] - 1] = j - 1
    if any(cost[i][j] >= INF for i, j in enumerate(chosen)):
        return None
    return chosen


def edit_cost(old, new):
    if old == new:
        return 0
    # Keep as much of the old chord as possible. Adding a key costs less
    # than removing one. This measures key count, not lever ergonomics.
    return 400 + 10 * len(set(old) - set(new)) + 4 * len(set(new) - set(old)) + 3 * len(new)


def extension_cost(original, name, chord, roots):
    """Reward the old rule for extending a verb, e.g. go + T = go to."""
    base, sep, _ = name.partition("+")
    if not sep or base not in original:
        return 0
    extra = set(original[name]) - set(original[base])
    if set(chord) == set(roots[base]) | extra:
        return 0
    return 50 + 10 * len(set(roots[base]) - set(chord))


class Search:
    def __init__(self, layout, phoenix, lapwing, strict, keep_left=(), keep_right=(),
                 lapwing_weight=5, max_left=7, max_right=8, max_pinky=4):
        self.layout = layout
        self.pins = (set(keep_left), set(keep_right))
        self.original = (layout.left, layout.right)
        self.chords = ([c for c in LEFT_CHORDS if len(c) <= max_left],
                       [c for c in RIGHT_CHORDS if len(c) <= max_right and
                        1 + len(set(c) & set("TSZ")) <= max_pinky])
        for names, original, chords in zip(self.pins, self.original, self.chords):
            check(names <= original.keys(), f"Unknown pin(s): {sorted(names - original.keys())}")
            check(len(chords) >= len(original), "Key limit leaves too few distinct chords")
            check(all(original[k] in chords for k in names), "Pinned chord exceeds the key limit")
        if keep_left and keep_right:
            fixed_left = {k: layout.left[k] for k in keep_left}
            fixed_right = {k: layout.right[k] for k in keep_right}
            for name, db in [("Phoenix", phoenix), ("Lapwing", lapwing)]:
                if name == "Lapwing" and not strict:
                    continue
                for layer, kind, stroke, starter, ender in db.collisions(fixed_left, fixed_right):
                    if layer == "FV":
                        raise ValueError(f"No compatible layout. Pins {starter} and {ender} force "
                                         f"{stroke} ({name}, {kind}).")
        self.nv = {s: phoenix.nv[s] + lapwing.nv[s] // 2 for s in LEFT_CHORDS}
        self.edge = []
        for i in range(4):
            costs = {pair: (INF if strict else n * lapwing_weight)
                     for pair, n in lapwing.counts[i].items()}
            costs.update(dict.fromkeys(phoenix.counts[i], INF))
            self.edge.append(costs)
        # A set of still available enders fits into a single Python integer.
        self.allowed = {}
        for l in self.chords[0]:
            self.allowed[l] = sum(
                1 << i for i, r in enumerate(self.chords[1])
                if self.edge[int(not l) + 2 * int(not r)].get((l, r), 0) < INF)
        self.old_mask = self.mask(layout.right.values())
        self.required = self.mask([layout.right[k] for k in self.pins[1]])

    def mask(self, chords):
        return sum(1 << i for i, r in enumerate(self.chords[1]) if r in chords)

    def seed(self, attempt, rng):
        """Grow the left bank while reserving enough distinct compatible enders.

        During seeding a moved empty slot is conservatively treated like a
        normal word. The assignment step evaluates its exact restrictions.
        """
        old = self.layout.left
        original = set(old.values())
        selected = {old[k] for k in self.pins[0]}
        available = (1 << len(self.chords[1])) - 1
        for l in selected:
            available &= self.allowed[l]
        needed = len(self.layout.right)
        if count(available) < needed or available & self.required != self.required:
            return None
        # Different runs favor retaining starters, retaining enders, or
        # starting with a particularly sparse region of the dictionary.
        bias = (1, 100, 0, 3, 10, 0.5)[attempt % 6]
        preference = {l: bias * (l in original) + (rng.random() * 2 if attempt >= 6 else 0)
                      for l in LEFT_CHORDS}
        pool = [l for l in self.chords[0] if l not in selected and
                (l or "empty" not in self.pins[0])]
        # Seed some runs with a familiar short chord that a pure greedy
        # approach would discard because of how many enders it excludes.
        if attempt >= 6:
            short = [c for c in pool if c in original and len(c) <= 2]
            if short:
                preference[rng.choice(short)] += 1000
        while len(selected) < len(old):
            best = None
            for l in pool:
                remaining = available & self.allowed[l]
                if remaining & self.required != self.required or count(remaining) < needed:
                    continue
                score = (preference[l] + count(remaining & self.old_mask) +
                         count(remaining) / (10 if bias == 0 else 100))
                if best is None or score > best[0]:
                    best = score, l, remaining
            if best is None:
                return None
            _, l, available = best
            pool.remove(l)
            selected.add(l)
        left = {"empty": ""} if "" in selected else {}
        left.update((k, code) for k, code in old.items() if k not in left and code in selected)
        free = sorted(selected - set(left.values()), key=lambda s: (len(s), s))
        left.update(zip([k for k in old if k not in left], free))
        return left

    def fit(self, side, fixed, roots=None):
        """Reassign a whole bank with the opposite bank held fixed."""
        original = self.original[side]
        special = ("empty", "aux")[side]
        options = self.chords[side]
        costs = {}
        for code in options:
            for restricted in (False, True):
                if not code and not restricted:
                    continue
                price = self.nv[code] if side == 0 and not restricted else 0
                for name, other in fixed.items():
                    if side == 0:
                        table = self.edge[int(restricted) + 2 * (name == "aux")]
                        price += table.get((code, other), 0)
                    else:
                        table = self.edge[(name == "empty") + 2 * restricted]
                        price += table.get((other, code), 0)
                    if price >= INF:
                        break
                if price < INF:
                    costs[code, restricted] = price
        candidates = [c for c in options if (c, True) in costs or (c, False) in costs]
        matrix = []
        for name, old in original.items():
            if name in self.pins[side] or (roots and "+" not in name):
                pinned = roots[name] if roots else old
                matrix.append([costs.get((c, name == special), INF) if c == pinned else INF
                               for c in candidates])
            else:
                matrix.append([costs.get((c, name == special), INF) + edit_cost(old, c) +
                               (extension_cost(original, name, c, roots) if roots else 0)
                               for c in candidates])
        chosen = assignment(matrix)
        if chosen is None:
            return None
        return {name: candidates[j] for name, j in zip(original, chosen)}

    def score(self, left, right):
        total = sum(edit_cost(old[k], c) for old, result in zip(self.original, (left, right))
                    for k, c in result.items())
        total += sum(extension_cost(self.layout.right, k, c, right) for k, c in right.items())
        for name, l in left.items():
            if name != "empty":
                total += self.nv[l]
            for verb, r in right.items():
                total += self.edge[(name == "empty") + 2 * (verb == "aux")].get((l, r), 0)
        return total

    def solve(self, starts=12, seed=1):
        rng = random.Random(seed)
        best, seen = None, set()
        for attempt in range(starts):
            left = self.seed(attempt, rng)
            while left and tuple(sorted(left.items())) not in seen:
                seen.add(tuple(sorted(left.items())))
                right = self.fit(1, left)
                if not right:
                    break
                left = self.fit(0, right)
                if not left:
                    break
                score = self.score(left, right)
                if best is None or score < best[0]:
                    best = (score, left, right)
        if best is None:
            raise ValueError("No compatible layout found. Try relaxing pins or increasing --starts.")
        _, left, right = best
        return left, self.fit(1, left, roots=right)
