/** A style sheet imported as text, which the build puts in the script. */
declare module '*.css' {
  const css: string
  export default css
}
