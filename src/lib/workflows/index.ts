import { defineSchedule, registerWorkflows, weekly } from "@lovable.dev/workflows-sdk";

import { scanBourse } from "./scan-bourse";

// The full US volume of a day is published after midnight in New York, so each trading day is read
// the next morning, Saturday included.
const morningScan = defineSchedule({
  id: "scan-bourse-matin",
  workflow: scanBourse,
  cadence: weekly({ on: ["tue", "wed", "thu", "fri", "sat"], at: [7] }),
  timeZone: "Europe/Paris",
  input: {},
  overlapPolicy: "skip",
});

export default registerWorkflows({ workflows: [scanBourse], triggers: [morningScan] });
