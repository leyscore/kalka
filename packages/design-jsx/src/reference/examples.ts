import dedent from 'dedent'

/** Designs that agents read as models of good JSX, in prompts and in the skill they install. */
export const AUTHORING_EXAMPLES = [
  {
    title: 'Card as tall as its text',
    jsx: dedent`<Frame name="Delivery" flex="col" w={320} h="hug" p={20} gap={6} rounded={16} bg="#F6F4EF">
  <Text name="Title" size={16} weight="bold" color="#1D1B16">Your order is on its way</Text>
  <Text name="Details" w="fill" size={14} color="#6A6558">It should reach you on Thursday, before noon. We will write again once it is at your door.</Text>
</Frame>`
  },
  {
    title: 'Spacing and type from variables',
    jsx: dedent`<Frame name="Delivery" flex="col" w={320} h="hug" p={designVar('Space/medium')} gap={designVar('Space/small')} bg="#F6F4EF">
  <Text name="Details" w="fill" size={designVar('Type/body')} lineHeight={designVar('Type/body-leading')} letterSpacing={designVar('Type/body-tracking')} color="#1D1B16">It should reach you on Thursday, before noon.</Text>
</Frame>`
  }
] as const
