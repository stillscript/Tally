// "Paste cooked meal": saves the meal copied from By Heart as one of your foods, then opens it to log a portion.
import { S, upsertFood, toast } from '../store.js';
import { cookedFood } from '../cooked.js';
import { openSheet } from './nav.js';
import { mealForTime, todayKey } from '../util.js';

export async function pasteCooked({ meal = mealForTime(), date = todayKey(), fromLog } = {}) {
  let text = '';
  try {
    text = await navigator.clipboard.readText();
  } catch {
    text = prompt('Paste the line you copied from By Heart') || ''; // the phone didn't allow reading the clipboard
    if (!text) return;
  }
  const food = cookedFood(text);
  if (!food) return toast('That isn’t a cooked meal. In By Heart, tap Send to Tally, then try again');
  const saved = await upsertFood({ ...(S.foods.get(food.id) || {}), ...food });
  openSheet('food', { food: saved, meal, date, fromLog });
}
