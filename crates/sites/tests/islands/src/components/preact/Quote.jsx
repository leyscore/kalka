export default function Quote({ by, children }) {
  return (
    <figure class="quote">
      <blockquote>{children}</blockquote>
      <figcaption>By {by}</figcaption>
    </figure>
  );
}
