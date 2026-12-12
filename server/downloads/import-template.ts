// Import leads → Download template: the Master Lead template, built fresh so its states and districts are current.
import { requireUser } from "@/lib/dal";
import { buildLeadTemplate } from "@/lib/import/template";

export async function importTemplate() {
  await requireUser("manager", "admin");
  const file = await buildLeadTemplate();
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="Rite_Solar_Master_Lead_Template.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
