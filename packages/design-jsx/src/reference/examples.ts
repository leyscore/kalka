import dedent from 'dedent'

export interface AuthoringExample {
  title: string
  jsx: string
}

/** Shown to the assistant and in the skill as they are written; the tests of Core draw them. */
export const AUTHORING_EXAMPLES: readonly AuthoringExample[] = [
  {
    title: 'A card as tall as its text',
    jsx: dedent`<Frame name="Reminder" flex="col" w={280} h="hug" px={20} py={16} gap={6} rounded={12} bg="#F4F5F7">
  <Text name="Title" w="fill" size={15} weight="bold" color="#121214">Train at 9:40</Text>
  <Text name="Detail" w="fill" size={13} lineHeight={19} color="#5B616B">Platform 4. The café by the entrance opens at eight.</Text>
</Frame>`
  },
  {
    title: 'The same, with the variables of the document',
    jsx: dedent`<Frame name="Reminder" flex="col" w={280} h="hug" p={designVar('Space/medium')} gap={designVar('Space/small')} bg="#F4F5F7">
  <Text name="Detail" w="fill" size={designVar('Type/body')} lineHeight={designVar('Type/body-leading')} letterSpacing={designVar('Type/body-tracking')} color="#5B616B">Platform 4. The café by the entrance opens at eight.</Text>
</Frame>`
  }
]
