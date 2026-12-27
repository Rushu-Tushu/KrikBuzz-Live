import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyBall,
  bucketForRuns,
  emptyInningsState,
  oversText,
  runRate,
  scorePrediction,
} from "../src/cricket.js";

describe("scorecard maths", () => {
  it("counts overs from legal balls only", () => {
    assert.equal(oversText(0), "0.0");
    assert.equal(oversText(6), "1.0");
    assert.equal(oversText(7), "1.1");
    assert.equal(oversText(125), "20.5");
  });

  it("computes run rate from legal balls", () => {
    assert.equal(runRate(0, 0), 0);
    assert.equal(runRate(12, 6), 12);
    assert.equal(runRate(10, 7), 8.57);
  });

  it("does not count a wide as a legal ball", () => {
    let state = emptyInningsState("India", "Australia");
    state = applyBall(state, {
      batter: state.striker,
      non_striker: state.nonStriker,
      bowler: "Mitchell Starc",
      runs_bat: 0,
      extras: 1,
      extra_type: "wide",
      total_runs: 1,
      wicket: 0,
      legal: 0,
    });
    assert.equal(state.runs, 1);
    assert.equal(state.legalBalls, 0);
    assert.equal(oversText(state.legalBalls), "0.0");
  });

  it("scores prediction buckets", () => {
    assert.equal(bucketForRuns(5), "0-5");
    assert.equal(bucketForRuns(6), "6-10");
    assert.equal(bucketForRuns(11), "11+");
    assert.equal(scorePrediction("6-10", 8), 10);
    assert.equal(scorePrediction("6-10", 4), 3);
    assert.equal(scorePrediction("0-5", 12), 0);
  });
});
