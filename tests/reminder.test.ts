import assert from "node:assert/strict";
import test from "node:test";
import { REMINDER_DEFAULTS, backgroundWanted, minutesOf, normalizeSettings, reminderDue, shownState, snoozedState } from "../src/reminder.ts";

const at = (text: string) => new Date(text); // yerel saat
const facts = { ownDone: 0, open: 4, busy: false };

test("the reminder appears after the set time only to someone with no completed work today", () => {
  const wednesday = "2026-12-30";
  assert.equal(reminderDue(at(`${wednesday}T09:59:00`), REMINDER_DEFAULTS, null, facts), false);
  assert.equal(reminderDue(at(`${wednesday}T10:00:00`), REMINDER_DEFAULTS, null, facts), true);
  assert.equal(reminderDue(at(`${wednesday}T14:00:00`), REMINDER_DEFAULTS, null, { ...facts, ownDone: 1 }), false);
  assert.equal(reminderDue(at(`${wednesday}T14:00:00`), REMINDER_DEFAULTS, null, { ...facts, open: 0 }), false);
  assert.equal(reminderDue(at(`${wednesday}T14:00:00`), REMINDER_DEFAULTS, null, { ...facts, busy: true }), false);
  assert.equal(reminderDue(at(`${wednesday}T14:00:00`), { ...REMINDER_DEFAULTS, enabled: false }, null, facts), false);
  // Hafta sonu yalnızca ayar izin verirse.
  assert.equal(reminderDue(at("2027-01-02T14:00:00"), REMINDER_DEFAULTS, null, facts), false);
  assert.equal(reminderDue(at("2027-01-02T14:00:00"), { ...REMINDER_DEFAULTS, weekdaysOnly: false }, null, facts), true);
});

test("snoozing delays the reminder and the daily limit stops it until the next day", () => {
  const settings = { ...REMINDER_DEFAULTS, snoozeMinutes: 30, maxPerDay: 2 };
  let state = shownState(at("2026-12-30T10:00:00"), null);
  assert.deepEqual([state.day, state.shown], ["2026-12-30", 1]);
  state = snoozedState(at("2026-12-30T10:01:00"), state, settings);
  assert.equal(reminderDue(at("2026-12-30T10:30:00"), settings, state, facts), false);
  assert.equal(reminderDue(at("2026-12-30T10:31:00"), settings, state, facts), true);
  state = snoozedState(at("2026-12-30T10:32:00"), shownState(at("2026-12-30T10:31:00"), state), settings);
  assert.equal(state.shown, 2);
  assert.equal(reminderDue(at("2026-12-30T17:00:00"), settings, state, facts), false, "günlük hak doldu");
  assert.equal(reminderDue(at("2026-12-31T10:00:00"), settings, state, facts), true, "ertesi gün sayaç sıfırlanır");
  assert.equal(shownState(at("2026-12-31T10:00:00"), state).shown, 1);
});

test("stored settings are repaired instead of trusted", () => {
  assert.deepEqual(normalizeSettings(null), REMINDER_DEFAULTS);
  assert.deepEqual(normalizeSettings({ enabled: false, time: "8:30", snoozeMinutes: 1, maxPerDay: 99, weekdaysOnly: false }),
    { enabled: false, time: "8:30", snoozeMinutes: 5, maxPerDay: 10, weekdaysOnly: false, background: true });
  // Arka planda çalışma yalnızca hatırlatıcı açıkken istenir.
  assert.equal(backgroundWanted(REMINDER_DEFAULTS), true);
  assert.equal(backgroundWanted({ ...REMINDER_DEFAULTS, enabled: false }), false);
  assert.equal(backgroundWanted(normalizeSettings({ background: false })), false);
  assert.deepEqual(normalizeSettings({ time: "akşam", snoozeMinutes: Number.NaN } as never), REMINDER_DEFAULTS);
  assert.deepEqual([minutesOf("08:30"), minutesOf("25:00"), minutesOf("")], [510, 600, 600]);
});
