// A small picture for every food: the phone's own emoji, matched from the food's name.
// No downloads, works offline, and on iPhone it's Apple's emoji set. Rules run top to bottom,
// so specific names come before general ones (sweet potato before potato, peanut butter before butter).
const RULES = [
  // drinks
  [/\b(coke|cola|pepsi|sprite|soda|soft drink|dr\.? ?pepper|mountain dew|mtn dew|fanta|7 ?up|ginger ale|root beer|energy drink|monster|red bull|gatorade|powerade|lemonade|shake|smoothie)\b/, '🥤'],
  [/\b(coffee|espresso|latte|cappuccino|americano|macchiato|cold brew|mocha)\b/, '☕'],
  [/\b(tea|matcha|chai)\b/, '🍵'],
  [/\b(juice)\b/, '🧃'],
  [/\b(beer|ale|lager|ipa)\b/, '🍺'],
  [/\b(wine|champagne|prosecco)\b/, '🍷'],
  [/\b(whiskey|whisky|bourbon|liquor|vodka|tequila|rum|gin)\b/, '🥃'],
  [/\b(cocktail|margarita|martini)\b/, '🍸'],
  [/\b(water|seltzer|sparkling)\b/, '💧'],
  // breakfast and grains
  [/\b(chips|crisps|doritos)\b/, '🍟'],
  [/\b(crackers?|rice cakes?)\b/, '🍘'],
  [/\b(whey|protein powder|casein)\b/, '🥤'],
  [/\b(oat|oats|oatmeal|porridge|cereal|granola|muesli|cheerios|corn flakes|bran flakes)\b/, '🥣'],
  [/\b(pancakes?|crepes?)\b/, '🥞'],
  [/\b(waffles?)\b/, '🧇'],
  [/\b(bagels?)\b/, '🥯'],
  [/\b(croissants?)\b/, '🥐'],
  [/\b(sandwich|sub|wrap|panini)\b/, '🥪'],
  [/\b(burrito|tortilla)\b/, '🌯'],
  [/\b(tacos?|quesadilla|nachos)\b/, '🌮'],
  [/\b(pizza)\b/, '🍕'],
  [/\b(burgers?|big mac|whopper|cheeseburger)\b/, '🍔'],
  [/\b(hot ?dogs?|sausages?|bratwurst)\b/, '🌭'],
  [/\b(fries|french fries|hash ?browns?)\b/, '🍟'],
  [/\b(sushi|sashimi|nigiri)\b/, '🍣'],
  [/\b(ramen|pho|noodle soup)\b/, '🍜'],
  [/\b(pasta|spaghetti|macaroni|penne|lasagna|noodles?|linguine|fettuccine)\b/, '🍝'],
  [/\b(curry)\b/, '🍛'],
  [/\b(soup|stew|chili|broth)\b/, '🍲'],
  [/\b(salad)\b/, '🥗'],
  [/\b(rice|quinoa|risotto|couscous)\b/, '🍚'],
  [/\b(bread|toast|bun|roll|pita|naan|baguette)\b/, '🍞'],
  [/\b(pretzels?)\b/, '🥨'],
  [/\b(popcorn)\b/, '🍿'],
  // eggs, meat, fish
  [/\b(eggs?|egg whites?|omelet|omelette)\b/, '🥚'],
  [/\b(bacon)\b/, '🥓'],
  [/\b(chicken|turkey|wings?|drumsticks?|thighs?|nuggets?|tenders?)\b/, '🍗'],
  [/\b(shrimp|prawns?|lobster|crab|scallops?)\b/, '🍤'],
  [/\b(salmon|tuna|tilapia|cod|fish|trout|halibut|sardines?|mackerel|bass)\b/, '🐟'],
  [/\b(steak|sirloin|ribeye|beef|brisket|filet|veal|lamb|bison|venison|jerky)\b/, '🥩'],
  [/\b(pork|ham|ribs|chop|meatballs?)\b/, '🍖'],
  [/\b(tofu|tempeh|seitan)\b/, '🥢'],
  [/\b(cookies?|biscuits?)\b/, '🍪'],
  [/\b(chocolate|cocoa)\b/, '🍫'],
  // dairy
  [/\b(half and half|heavy cream|whipped cream|sour cream)\b/, '🥛'],
  [/\b(ice cream|gelato|frozen yogurt|froyo)\b/, '🍨'],
  [/\b(cheese|mozzarella|cheddar|parmesan|feta|brie|string cheese|cottage cheese)\b/, '🧀'],
  [/\b(yogurt|yoghurt|skyr|kefir)\b/, '🥛'],
  [/\b(milk|creamer)\b/, '🥛'],
  [/\b(peanut butter|almond butter|nut butter|peanuts?|almonds?|walnuts?|cashews?|pecans?|pistachios?|nuts|trail mix)\b/, '🥜'],
  [/\b(butter|ghee)\b/, '🧈'],
  [/\b(olive oil|olives?)\b/, '🫒'],
  [/\b(oil|mayo|mayonnaise|dressing)\b/, '🫗'],
  // fruit
  [/\b(sweet potato|sweet potatoes|yams?)\b/, '🍠'],
  [/\b(pineapple)\b/, '🍍'],
  [/\b(apples?|applesauce)\b/, '🍎'],
  [/\b(bananas?)\b/, '🍌'],
  [/\b(oranges?|clementines?|mandarins?|tangerines?|grapefruit)\b/, '🍊'],
  [/\b(lemons?|limes?)\b/, '🍋'],
  [/\b(strawberr(y|ies)|raspberr(y|ies)|berries)\b/, '🍓'],
  [/\b(blueberr(y|ies)|blackberr(y|ies))\b/, '🫐'],
  [/\b(grapes?|raisins?)\b/, '🍇'],
  [/\b(watermelon)\b/, '🍉'],
  [/\b(melon|cantaloupe|honeydew)\b/, '🍈'],
  [/\b(mangos?|mangoes)\b/, '🥭'],
  [/\b(peach(es)?|nectarines?|apricots?)\b/, '🍑'],
  [/\b(pears?)\b/, '🍐'],
  [/\b(cherr(y|ies))\b/, '🍒'],
  [/\b(kiwi)\b/, '🥝'],
  [/\b(avocados?|guacamole)\b/, '🥑'],
  [/\b(coconut)\b/, '🥥'],
  [/\b(dates|figs?|prunes?)\b/, '🍇'],
  // vegetables
  [/\b(broccoli|cauliflower|brussels sprouts?)\b/, '🥦'],
  [/\b(spinach|kale|lettuce|romaine|greens|arugula|cabbage|chard|bok choy|asparagus|celery)\b/, '🥬'],
  [/\b(carrots?)\b/, '🥕'],
  [/\b(tomato(es)?|salsa|marinara)\b/, '🍅'],
  [/\b(cucumbers?|zucchini|pickles?)\b/, '🥒'],
  [/\b(bell peppers?|peppers?)\b/, '🫑'],
  [/\b(onions?)\b/, '🧅'],
  [/\b(garlic)\b/, '🧄'],
  [/\b(mushrooms?)\b/, '🍄'],
  [/\b(corn)\b/, '🌽'],
  [/\b(eggplant)\b/, '🍆'],
  [/\b(peas|edamame|green beans?|snap peas)\b/, '🫛'],
  [/\b(beans?|lentils?|chickpeas?|hummus|black beans?)\b/, '🫘'],
  [/\b(potato(es)?|mashed)\b/, '🥔'],
  // sweets and snacks
  [/\b(protein bar|bars?|brownies?|candy bar)\b/, '🍫'],
  [/\b(donuts?|doughnuts?)\b/, '🍩'],
  [/\b(cupcakes?|muffins?)\b/, '🧁'],
  [/\b(cake|cheesecake)\b/, '🍰'],
  [/\b(pie)\b/, '🥧'],
  [/\b(candy|gummies|gummy|sweets)\b/, '🍬'],
  [/\b(honey|syrup|jam|jelly)\b/, '🍯'],
  [/\b(seeds?|flax|chia)\b/, '🌱'],
  [/\b(sauce|ketchup|mustard|bbq|sriracha|relish)\b/, '🥫'],
  [/\b(sugar|sweetener)\b/, '🍬'],
  [/\b(bowl|plate|meal|dinner|lunch|breakfast)\b/, '🍽️'],
];

const cache = new Map();

// food: a food, entry, or anything with a name (and optionally a brand).
export function foodIcon(food) {
  const key = `${food?.name || ''}|${food?.brand || ''}`.toLowerCase();
  if (cache.has(key)) return cache.get(key);
  // The main name first ("Oatmeal", not "cooked with water"), then the details, then the brand
  // (a vaguely named "Zero Sugar" by Coca-Cola is still a soda).
  const name = key.split('|')[0];
  const tries = [nameParts(name).title, name, key];
  let icon = null;
  for (const t of tries) {
    for (const [re, e] of RULES) if (re.test(t)) { icon = e; break; }
    if (icon) break;
  }
  const out = icon || '🍽️';
  cache.set(key, out);
  return out;
}

// A food-group tint for the tile behind the emoji, so lists scan at a glance.
const TONES = {
  protein: '🍗🥩🍖🥓🐟🍤🥚🥢🌭🍣',
  produce: '🍎🍌🍊🍋🍓🫐🍇🍉🍈🍍🥭🍑🍐🍒🥝🥑🥥🥦🥬🥕🍅🥒🫑🧅🧄🍄🌽🍆🫛🫘🥔🍠🥗🌱',
  grain: '🥣🥞🧇🥯🥐🥪🌯🌮🍕🍔🍟🍝🍜🍚🍞🥨🍿🍘🍛🍲',
  dairy: '🧀🥛🧈🍨',
  sweet: '🍫🍪🍩🧁🍰🥧🍬🍯',
  drink: '☕🍵🧃🍺🍷🥃🍸💧🥤',
  fat: '🥜🫒🫗',
};
export function foodTone(food) {
  const icon = foodIcon(food);
  for (const [tone, list] of Object.entries(TONES)) if (list.includes(icon)) return tone;
  return 'other';
}

// Friendlier names for database foods: "Oatmeal, cooked with water" → "Oatmeal" + "cooked with water".
export function nameParts(name) {
  const s = String(name || '');
  const i = s.indexOf(', ');
  // Long database descriptions ("Chicken, broilers or fryers, breast, …") stay whole.
  if (i < 2 || i > 40 || s.length - i > 30) return { title: s, detail: '' };
  return { title: s.slice(0, i), detail: s.slice(i + 2) };
}
