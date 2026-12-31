export const CATEGORIES: readonly { id: string; label: string; emoji: string; color: string }[] = [
  { id: "food", label: "Food", emoji: "🍔", color: "#ff8a54" },
  { id: "groceries", label: "Groceries", emoji: "🛒", color: "#4fc97a" },
  { id: "transport", label: "Transport", emoji: "🚗", color: "#43b4f5" },
  { id: "rent", label: "Rent", emoji: "🏠", color: "#8f78ff" },
  { id: "bills", label: "Bills", emoji: "🧾", color: "#ffc83d" },
  { id: "shopping", label: "Shopping", emoji: "🛍️", color: "#ff7db4" },
  { id: "health", label: "Health", emoji: "💊", color: "#2fcdbd" },
  { id: "fun", label: "Fun", emoji: "🎉", color: "#d974f2" },
  { id: "travel", label: "Travel", emoji: "✈️", color: "#5a8dff" },
  { id: "other", label: "Other", emoji: "📦", color: "#a7a3b8" },
];

// "other" is the last entry and is the fallback.
export function categoryById(id: string) {
  return CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[CATEGORIES.length - 1];
}
