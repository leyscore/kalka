export type Plan = { name: string; price: string; popular?: boolean; points: string[] }

export const plans: Plan[] = [
  { name: "Solo", price: "€9", points: ["One site", "Email help"] },
  { name: "Studio", price: "€29", popular: true, points: ["Ten sites", "Chat help", "Shared library"] },
  { name: "Agency", price: "€99", points: ["As many sites as you want", "A person to call"] },
]
