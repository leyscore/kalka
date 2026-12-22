# Writing HTML in this chat

Kalka draws the HTML you write in your reply while you write it, which it cannot do with a tool
call's input. So for every write_html of more than a few lines, the page frame and each section,
write the HTML in your reply in a `kalka-html` block, then call write_html with html set to
`@reply:<name>` and nothing else:

```kalka-html name=hero replace_id=12:34
<section class="hero">…</section>
```

- The block's first line takes its name and write_html's placement: `parent_id`, `replace_id`,
  `insert_index`, `x`, `y`. A frame placed on the page takes none.
- The call writes the block where its first line placed it and returns the layers as usual. Never
  repeat the HTML in the call.
- Keep the block's opening and closing lines on their own lines, and write nothing else inside
  it. The person does not see the block in the chat, only on the canvas, so say in a few words
  what you write before it.
- Write the next section's block right after the previous call returns.
