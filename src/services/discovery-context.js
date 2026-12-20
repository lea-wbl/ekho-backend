const key = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
const aliases = (card) =>
  card.facts
    .filter((f) => f.field === "Aliases")
    .flatMap((f) => f.value.split(/[,;·\n]/))
    .map(key)
    .filter(Boolean);

export function discoveryContext(cards, notes) {
  const words = value => key(value).replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  const texts = notes.map(n => " " + words(n.content) + " ");
  const mentioned = name => {
    const phrase = words(name);
    return phrase && texts.some(text => text.includes(" " + phrase + " "));
  };
  const names = new Map(cards.map((c) => [c.id, c.name]));
  const allowed = new Set([
    "Aliases",
    "Age",
    "Origin",
    "Occupation",
    "Powers & abilities",
    "Appearance",
    "Relationship",
  ]);
  const context = [];
  let remaining = 12000;
  for (const c of cards) {
    if (
      ![key(c.name), key(c.name).split(" ")[0], ...aliases(c)].some(mentioned)
    )
      continue;
    const entry = {
      name: c.name,
      aliases: aliases(c),
      hairColor: c.hairColor,
      eyeColor: c.eyeColor,
      facts: c.facts
        .filter((f) => allowed.has(f.field) && f.field !== "Aliases")
        .map((f) => [
          f.field,
          f.value.slice(0, 200),
          ...(f.target ? [names.get(f.target)] : []),
        ]),
    };
    if (JSON.stringify(entry).length > remaining) entry.facts = [];
    const size = JSON.stringify(entry).length;
    if (size <= remaining) {
      context.push(entry);
      remaining -= size;
    }
  }
  return context;
}

export function novelSuggestions(cards, pending, incoming) {
  const names = new Map(cards.map((c) => [key(c.name), c]));
  const ids = new Map(cards.map((c) => [c.id, c]));
  const nicknames = new Map();
  for (const c of cards)
    for (const alias of new Set(aliases(c))) {
      nicknames.set(alias, nicknames.has(alias) ? null : c);
    }
  const resolve = (name) => names.get(key(name)) ?? nicknames.get(key(name));
  const signature = (s) =>
    JSON.stringify([key(s.name), s.field, key(s.related), key(s.value)]);
  const known = new Set();
  function remember(s) {
    known.add(signature(s));
    if (s.field === "Relationship" && s.inverse)
      known.add(
        signature({ ...s, name: s.related, related: s.name, value: s.inverse }),
      );
  }
  for (const s of pending) remember(s);
  for (const c of cards) {
    for (const f of c.facts)
      remember({ ...f, name: c.name, related: ids.get(f.target)?.name });
    for (const [field, value] of [
      ["Hair color", c.hairColor],
      ["Eye color", c.eyeColor],
    ]) {
      if (value) remember({ name: c.name, field, value });
    }
  }
  const result = [];
  for (const raw of incoming) {
    const card = resolve(raw.name);
    const s = { ...raw, name: card?.name ?? raw.name.trim(), related: "" };
    if (s.field === "Name" && card) continue;
    if (
      s.field === "Aliases" &&
      card &&
      [key(card.name), ...aliases(card)].includes(key(s.value))
    )
      continue;
    if (s.field === "Relationship") {
      s.related = resolve(raw.related)?.name ?? raw.related.trim();
      if (key(s.related) === key(s.name)) continue;
    }
    if (known.has(signature(s))) continue;
    remember(s);
    result.push(s);
  }
  return result;
}
