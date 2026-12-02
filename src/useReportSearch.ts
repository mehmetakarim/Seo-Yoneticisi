import { computed, ref, type Ref } from "vue";

function fold(value: string) {
  return value.toLocaleLowerCase("tr-TR").replace(/ı/g, "i").normalize("NFD").replace(/\p{M}/gu, "");
}

export function useReportSearch<T>(records: Readonly<Ref<readonly T[]>>, searchFields: (record: T) => string[], search = ref("")) {
  const terms = computed(() => fold(search.value.trim()).split(/\s+/).filter(Boolean));
  const filtered = computed(() => {
    if (!terms.value.length) return records.value;
    return records.value.filter((record) => {
      const text = fold(searchFields(record).join(" "));
      return terms.value.every((term) => text.includes(term));
    });
  });
  return { search, filtered };
}
