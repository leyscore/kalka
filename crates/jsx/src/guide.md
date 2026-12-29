# Design JSX

An element is a layer and its props are its look, in pixels and CSS colors. Around them is JavaScript: constants, functions, `map`, conditions and templates work. The code ends with the elements to draw.

- Layers: `Frame`, `Section`, `Group`, `Text`, `Rectangle`, `Ellipse`, `Line`, `Star`, `Polygon`, `Vector`, `Icon` (`<Icon name="lucide:heart" size={20} />`), `svg`.
- Components: `Component`, `ComponentSet`, `<Instance of="Button" />`, and controls such as `Switch.Root`.
- Place and size: `x`, `y`, `w`, `h` (a number, `"hug"` or `"fill"`), `minW`, `maxW`, `minH`, `maxH`, `rotate`, `opacity`.
- Layout: `flex="row"` or `"col"`, `gap`, `p`, `px`, `py`, `pt`, `pr`, `pb`, `pl`, `justify`, `items`, `wrap`, `grow`, `grid`, `position`.
- Look: `bg`, `fills`, `stroke`, `strokeWidth`, `rounded`, `roundedTL`, `roundedTR`, `roundedBL`, `roundedBR`, `shadow`, `blur`, `effects`, `blendMode`, `overflow`.
- Text: `size`, `font`, `weight`, `color`, `lineHeight`, `letterSpacing`, `textAlign`, `textCase`, `textDecoration`.
- Any layer: `name`, `visible`, `locked`.
- Helpers: `linearGradient`, `radialGradient`, `angularGradient`, `diamondGradient`, `dropShadow`, `innerShadow`, `layerBlur`, `backgroundBlur`, `designVar("variable name")`.

```jsx
const plans = [{ name: "Solo", price: 12 }, { name: "Team", price: 40 }]

<Frame name="Plans" flex="row" gap={16} p={24} bg="#ffffff" rounded={16}>
  {plans.map((plan) => (
    <Frame name={plan.name} flex="col" gap={8} p={20} w={200} bg="#f4f4f5" rounded={12}>
      <Text size={14} weight={500} color="#52525b">{plan.name}</Text>
      <Text size={28} weight={700} color="#18181b">{`$${plan.price}`}</Text>
    </Frame>
  ))}
</Frame>
```

## A component in code

One function, exported by default, is a component. Its parameters are its settings, in the panel at the right of the canvas; what their defaults are says what they take: words, a number, yes or no, a color. Words the code compares or looks up in a list are a choice, and `children` is a slot. Each instance is drawn from its own values, and what is changed on the component by hand is written back in its code.

```jsx
export default function Tag({ label = "New", tone = "calm", color = "#2f5bea", count = 0 }) {
  const strong = tone === "strong"
  return (
    <Frame flex="row" items="center" gap={6} px={10} py={4} bg={strong ? color : "#eef1fb"} rounded={99}>
      <Text size={13} weight={600} color={strong ? "#ffffff" : color}>{label}</Text>
      {count > 0 && <Text size={12} color={strong ? "#ffffff" : color}>{count}</Text>}
    </Frame>
  )
}
```
