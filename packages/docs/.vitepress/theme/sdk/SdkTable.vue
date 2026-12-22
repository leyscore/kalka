<script
  setup
  lang="ts"
  generic="Row extends { name: string; description: string; required?: boolean }"
>
/** What the rows are, then the fields shown beside each name; a `chip` holds code. */
defineProps<{
  heading: string
  columns: ReadonlyArray<{ field: keyof Row & string; label: string; chip?: boolean }>
  rows: Row[]
}>()
</script>

<template>
  <div class="scroller">
    <table>
      <thead>
        <tr>
          <th>{{ heading }}</th>
          <th v-for="{ field, label } in columns" :key="field">{{ label }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.name">
          <td>
            <code class="name">{{ row.name }}<span v-if="row.required">*</span></code>
            <div v-if="row.description" class="note">{{ row.description }}</div>
          </td>
          <td v-for="{ field, chip } in columns" :key="field">
            <span v-if="!chip" class="note">{{ row[field] }}</span>
            <code v-else-if="row[field]" class="chip">{{ row[field] }}</code>
            <span v-else>—</span>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
/* Two classes deep, so these win over what VitePress gives every table of a page. */
.scroller {
  overflow-x: auto;

  table {
    width: 100%;
    border-collapse: separate;
    border-spacing: 0;
    font-size: 14px;
  }

  th,
  td {
    padding: 16px;
    border: 1px solid var(--vp-c-divider);
    vertical-align: top;
  }

  th {
    background: var(--vp-c-bg-soft);
    font-weight: 600;
    text-align: left;
    color: var(--vp-c-text-2);

    &:first-child {
      border-top-left-radius: 14px;
    }

    &:last-child {
      border-top-right-radius: 14px;
    }
  }

  .name {
    color: var(--vp-c-brand-1);
  }

  .note {
    line-height: 1.6;
    color: var(--vp-c-text-2);
  }

  div.note {
    margin-top: 8px;
  }

  .chip {
    display: inline-block;
    padding: 4px 10px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 10px;
    background: var(--vp-c-bg-soft);
    white-space: nowrap;
    color: var(--vp-c-text-1);
  }
}
</style>
