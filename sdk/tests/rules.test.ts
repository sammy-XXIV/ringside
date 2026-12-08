import { strict as assert } from "assert";
import { readFileSync } from "fs";
import { join } from "path";
import { Game, resolveTurn } from "../rules";

type Fixture = { name: string; input: Game; a: number | null; b: number | null; expected: Game };
const fixtures = readFileSync(join(__dirname, "..", "fixtures.ndjson"), "utf8").trim().split("\n").map((line) => JSON.parse(line) as Fixture);

describe("TypeScript mirror against Rust fixtures", () => {
  for (const fixture of fixtures) {
    it(fixture.name, () => {
      assert.deepEqual(resolveTurn(fixture.input, fixture.a, fixture.b), fixture.expected);
    });
  }
});
