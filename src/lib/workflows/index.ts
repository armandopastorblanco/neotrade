import { defineSchedule, registerWorkflows, weekly } from "@lovable.dev/workflows-sdk";

import { envoiAlertes } from "./envoi-alertes";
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

// Each person picks an hour in the settings, on the days that have a scan.
const alertHours = defineSchedule({
  id: "envoi-alertes-heure",
  workflow: envoiAlertes,
  cadence: weekly({
    on: ["tue", "wed", "thu", "fri", "sat"],
    at: [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22],
  }),
  timeZone: "Europe/Paris",
  input: {},
  overlapPolicy: "skip",
});

export default registerWorkflows({
  workflows: [scanBourse, envoiAlertes],
  triggers: [morningScan, alertHours],
});
