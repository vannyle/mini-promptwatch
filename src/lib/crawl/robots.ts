/**
 * Minimal robots.txt support: the rules for our user agent (or "*"), longest-match
 * Allow/Disallow with "*" and "$" wildcards, and Sitemap lines.
 */

export type Robots = { rules: Array<{ allow: boolean; pattern: string }>; sitemaps: string[] };

export function parseRobots(body: string, userAgent: string): Robots {
  const token = userAgent.split("/")[0].toLowerCase();
  const groups: Array<{ agents: string[]; rules: Robots["rules"] }> = [];
  const sitemaps: string[] = [];
  let current: { agents: string[]; rules: Robots["rules"] } | null = null;
  let lastWasAgent = false;

  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === "sitemap") {
      if (value) sitemaps.push(value);
      continue;
    }
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (key === "allow" || key === "disallow") {
      if (key === "disallow" && !value) continue; // "Disallow:" with no path allows everything
      current.rules.push({ allow: key === "allow", pattern: value });
    }
  }

  const specific = groups.filter((g) => g.agents.some((a) => a !== "*" && token.includes(a)));
  const chosen = specific.length ? specific : groups.filter((g) => g.agents.includes("*"));
  return { rules: chosen.flatMap((g) => g.rules), sitemaps };
}

function patternToRegex(pattern: string): RegExp {
  const anchored = pattern.endsWith("$");
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split("*")
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp("^" + body + (anchored ? "$" : ""));
}

export function isAllowed(robots: Robots, url: string): boolean {
  let path: string;
  try {
    const u = new URL(url);
    path = u.pathname + u.search;
  } catch {
    return false;
  }
  let best: { allow: boolean; len: number } | null = null;
  for (const r of robots.rules) {
    if (patternToRegex(r.pattern).test(path)) {
      const len = r.pattern.length;
      // Longest match wins; on a tie, Allow wins.
      if (!best || len > best.len || (len === best.len && r.allow)) best = { allow: r.allow, len };
    }
  }
  return best ? best.allow : true;
}
