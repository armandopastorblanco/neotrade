import { defineSchedule, registerWorkflows, weekly, hourly } from "@lovable.dev/workflows-sdk";

import { preselection } from "./preselection";
import { envoiAlertes } from "./envoi-alertes";
import { scanBourse } from "./scan-bourse";
import { synchroPortefeuille } from "./synchro-portefeuille";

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

const mondaySync = defineSchedule({
  id: "synchro-portefeuille-lundi",
  workflow: synchroPortefeuille,
  cadence: weekly({ on: ["mon"], at: [7] }),
  timeZone: "Europe/Paris",
  input: {},
  overlapPolicy: "skip",
});

const preselectionSchedule = defineSchedule({
  id: "preselection-reprise",
  workflow: preselection,
  cadence: hourly(),
  timeZone: "Europe/Paris",
  input: {},
  overlapPolicy: "skip",
});

export default registerWorkflows({
  workflows: [preselection, scanBourse, envoiAlertes, synchroPortefeuille],
  triggers: [preselectionSchedule, morningScan, alertHours, mondaySync],
});
