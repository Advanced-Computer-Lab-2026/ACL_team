// How a slot's number reads: a lecture is a "group", a tutorial or lab is just numbered
export function slotNumberLabel(type, number) {
  return type === "Lecture" ? `group ${number}` : `${String(type || "").toLowerCase()} ${number}`;
}

// The same, with a capital first letter: "Group 2", "Tutorial 3", "Lab 1"
export function slotNumberTitle(type, number) {
  const text = slotNumberLabel(type, number);

  return text.charAt(0).toUpperCase() + text.slice(1);
}

// "Tutorial 3" or "Lecture group 2" (the type included)
export function slotFullLabel(type, number) {
  return type === "Lecture" ? `Lecture group ${number}` : `${type} ${number}`;
}
