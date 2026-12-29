<script>
  export let title = 'An old one';
  let words = 'Written in the old way';
</script>

<h3 {title}>{title}</h3>
<p>{words}</p>
<slot name="aside"><em>No aside</em></slot>
<slot />
