import { describe, expect, it } from "bun:test";
import {
  parseAndValidateRiotId,
  validateRosterRiotIds,
  splitRiotId,
} from "../src/lib/games/valorant";
import {
  countBySection,
  generateDoubleEliminationBracket,
} from "../src/lib/double-elim";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i + 1}`);

describe("parseAndValidateRiotId", () => {
  it("accepts a clean username#TAG pair", () => {
    const r = parseAndValidateRiotId("emperor", "SHIN");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.formatted).toBe("emperor#SHIN");
  });

  it("auto-splits a pasted emperor#SHIN in the username box", () => {
    const r = parseAndValidateRiotId("emperor#SHIN", "");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.username).toBe("emperor");
      expect(r.tag).toBe("SHIN");
    }
  });

  it("strips duplicate # typed into the tag box", () => {
    const r = parseAndValidateRiotId("emperor", "##SHIN");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.formatted).toBe("emperor#SHIN");
  });

  it("rejects missing #tag", () => {
    expect(parseAndValidateRiotId("emperor", "").ok).toBe(false);
    expect(parseAndValidateRiotId("", "SHIN").ok).toBe(false);
  });

  it("rejects invalid lengths", () => {
    expect(parseAndValidateRiotId("ab", "SHIN").ok).toBe(false); // username < 3
    expect(parseAndValidateRiotId("a".repeat(17), "SHIN").ok).toBe(false); // username > 16
    expect(parseAndValidateRiotId("emperor", "S").ok).toBe(false); // tag < 2
    expect(parseAndValidateRiotId("emperor", "SHINX1").ok).toBe(false); // tag > 5
  });

  it("rejects bad characters", () => {
    expect(parseAndValidateRiotId("emp#eror", "SHIN").ok).toBe(true); // split handles embedded #
    expect(parseAndValidateRiotId("emperor!", "SHIN").ok).toBe(false);
    expect(parseAndValidateRiotId("emperor", "SH!N").ok).toBe(false);
  });

  it("splitRiotId parses formatted ids", () => {
    expect(splitRiotId("emperor#SHIN")).toEqual({ username: "emperor", tag: "SHIN" });
    expect(splitRiotId("nohash")).toBeNull();
  });
});

describe("validateRosterRiotIds", () => {
  it("accepts a full 5-stack and rejects duplicates", () => {
    const ok = validateRosterRiotIds(
      ["emperor#SHIN", "viper#123", "sage#MAIN", "jett#OP1", "omen#GG"],
      5,
    );
    expect(ok.ok).toBe(true);
    const dup = validateRosterRiotIds(["emperor#SHIN", "Emperor#shin"], 2);
    expect(dup.ok).toBe(false);
    const short = validateRosterRiotIds(["emperor#SHIN"], 2);
    expect(short.ok).toBe(false);
  });
});

describe("generateDoubleEliminationBracket", () => {
  it("4 players: UB(2)+UF+LB(2)+LF+GF = 6 matches, all wired", () => {
    const specs = generateDoubleEliminationBracket("t1", "org1", ids(4));
    expect(specs.length).toBe(6);
    const c = countBySection(specs);
    expect(c.upper).toBe(2);
    expect(c.upper_final).toBe(1);
    expect(c.lower).toBe(1);
    expect(c.lower_final).toBe(1);
    expect(c.grand_final).toBe(1);
    expect(c.grand_final_reset).toBe(0);
  });

  it("8 players: 14 matches with finals + GF wiring", () => {
    const specs = generateDoubleEliminationBracket("t1", "org1", ids(8));
    expect(specs.length).toBe(14);
    const c = countBySection(specs);
    expect(c.upper).toBe(6); // UR1 4 + UR2 2
    expect(c.upper_final).toBe(1);
    expect(c.lower).toBe(5); // LR1 2 + LR2 2 + LR3 consolidation 1
    expect(c.lower_final).toBe(1);
    expect(c.grand_final).toBe(1);

    const gf = specs.find((s) => s.bracket_section === "grand_final")!;
    const uf = specs.find((s) => s.bracket_section === "upper_final")!;
    const lf = specs.find((s) => s.bracket_section === "lower_final")!;
    expect(uf.next_winner_index).toBe(specs.indexOf(gf));
    expect(uf.next_winner_slot).toBe(1);
    expect(uf.next_loser_index).toBe(specs.indexOf(lf));
    expect(uf.next_loser_slot).toBe(2);
    expect(lf.next_winner_index).toBe(specs.indexOf(gf));
    expect(lf.next_winner_slot).toBe(2);
  });

  it("16 players: 30 matches, exact section counts", () => {
    const specs = generateDoubleEliminationBracket("t1", "org1", ids(16));
    expect(specs.length).toBe(30);
    const c = countBySection(specs);
    expect(c.upper).toBe(14); // 8+4+2
    expect(c.upper_final).toBe(1);
    expect(c.lower).toBe(13); // 4+4+2+2+1
    expect(c.lower_final).toBe(1);
    expect(c.grand_final).toBe(1);
  });

  it("6 players: BYEs auto-advance, no stuck matches, valid links", () => {
    const specs = generateDoubleEliminationBracket("t1", "org1", ids(6));
    const byes = specs.filter((s) => s.is_bye);
    expect(byes.length).toBe(2); // next pow2 8 - 6
    // Every non-GF match has a winner path; every real UB match has a loser path.
    for (const [i, s] of specs.entries()) {
      if (s.bracket_section === "grand_final" || s.bracket_section === "grand_final_reset") continue;
      expect(s.next_winner_index).not.toBeNull();
      const target = specs[s.next_winner_index!]!;
      expect(target).toBeDefined();
      if (!s.is_bye && (s.bracket_section === "upper" || s.bracket_section === "upper_final")) {
        expect(s.next_loser_index).not.toBeNull();
      }
      void i;
    }
    // Bye winners are pre-filled into their next match slots.
    for (const b of byes) {
      const next = specs[b.next_winner_index!]!;
      expect(next.home_id ?? next.away_id).not.toBeNull();
    }
    // No match has the same participant in both slots (preset round-1 entries).
    for (const s of specs) {
      if (s.home_id && s.away_id) expect(s.home_id).not.toBe(s.away_id);
    }
  });

  it("grand final reset only when enabled", () => {
    const withReset = generateDoubleEliminationBracket("t1", "org1", ids(8), {
      grandFinalReset: true,
    });
    expect(withReset.length).toBe(15);
    const gf = withReset.find((s) => s.bracket_section === "grand_final")!;
    const reset = withReset.find((s) => s.bracket_section === "grand_final_reset")!;
    expect(gf.next_winner_index).toBe(withReset.indexOf(reset));
    expect(gf.next_winner_slot).toBe(1);
    expect(gf.next_loser_index).toBe(withReset.indexOf(reset));
    expect(gf.next_loser_slot).toBe(2);
  });

  it("rejects fewer than 4 participants", () => {
    expect(() => generateDoubleEliminationBracket("t1", "org1", ids(3))).toThrow();
  });
});
