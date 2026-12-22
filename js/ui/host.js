import { html } from '../preact.js';
import { S } from '../store.js';
import { FoodSheet } from './food.js';
import { ScannerSheet } from './scanner-sheet.js';
import { AddSheet } from './add.js';
import { QuickAddSheet } from './quickadd.js';
import { LabelSheet } from './label.js';
import { WeightSheet } from './weight.js';
import { CheckInSheet, PlateauSheet } from './checkin.js';
import { PlanSheet } from './plan.js';
import { WeighInsSheet } from './progress.js';
import { ProfileSheet, TargetsSheet, PreferencesSheet, FoodDataSheet, DataSheet } from './settings.js';
import { AppearanceSheet } from './appearance.js';
import { ZeroDrinksSheet } from './drinks.js';
import { TargetsInfoSheet } from './explain.js';
import { SaveMealSheet, MealTemplateSheet } from './meals.js';
import { AiSetupSheet, PhotoSheet, RestaurantSheet, CoachSheet, AiEntrySheet } from './ai.js';
import { VoiceSheet } from './voice.js';
import { WhatsNewSheet } from './whatsnew.js';
import { ScoreInfoSheet } from './week.js';
import { TimeSheet } from './timing.js';
import { DineOutSheet } from './dineout.js';

const SHEETS = {
  food: FoodSheet,
  scanner: ScannerSheet,
  add: AddSheet,
  quick: QuickAddSheet,
  label: LabelSheet,
  weight: WeightSheet,
  checkin: CheckInSheet,
  plateau: PlateauSheet,
  plan: PlanSheet,
  'weigh-ins': WeighInsSheet,
  profile: ProfileSheet,
  targets: TargetsSheet,
  preferences: PreferencesSheet,
  'food-data': FoodDataSheet,
  'your-data': DataSheet,
  appearance: AppearanceSheet,
  'zero-drinks': ZeroDrinksSheet,
  'targets-info': TargetsInfoSheet,
  'save-meal': SaveMealSheet,
  'meal-template': MealTemplateSheet,
  'ai-setup': AiSetupSheet,
  photo: PhotoSheet,
  restaurant: RestaurantSheet,
  'dine-out': DineOutSheet,
  coach: CoachSheet,
  'ai-entry': AiEntrySheet,
  voice: VoiceSheet,
  'whats-new': WhatsNewSheet,
  'score-info': ScoreInfoSheet,
  time: TimeSheet,
};

// Each sheet gets its key as `sheetKey` (for setDirty). Parked sheets stay mounted but hidden, so their state,
// including an AI request still running, survives until they're reopened.
export function SheetHost() {
  const show = (s, state) => {
    const C = SHEETS[s.type];
    return C ? html`<div class=${'sheet-layer ' + state} key=${s.key} hidden=${state === 'parked'}><${C} ...${s.props} sheetKey=${s.key} /></div>` : null;
  };
  return [
    ...S.ui.sheets.map(s => show(s, 'open')),
    ...(S.ui.parked || []).map(s => show(s, 'parked')),
    ...(S.ui.closing || []).map(s => show(s, 'closing')),
  ];
}
