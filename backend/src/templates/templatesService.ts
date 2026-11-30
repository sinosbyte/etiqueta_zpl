import { eq, asc } from 'drizzle-orm';
import { getDb, isUniqueViolation } from '../db/database';
import { templatesTable, usersTable } from '../db/schema';
import { Element } from '../zpl/types';
import { DEFAULT_TEMPLATE_CATEGORY, TemplateCategory } from './categories';
import { currentCompanyId, recordAudit } from '../audit/auditService';

export interface TemplatePayload {
  zpl: string;
  elements: Element[];
  labelWidth: number;
  labelHeight: number;
}

export interface TemplateSummary {
  id: number;
  name: string;
  description: string;
  category: string;
  labelWidth: number;
  labelHeight: number;
  updatedAt: string;
}

export interface TemplateDetail extends TemplateSummary {
  zpl: string;
  elements: Element[];
}

const summaryColumns = {
  id: templatesTable.id,
  name: templatesTable.name,
  description: templatesTable.description,
  category: templatesTable.category,
  labelWidth: templatesTable.labelWidth,
  labelHeight: templatesTable.labelHeight,
  updatedAt: templatesTable.updatedAt,
};

const toSummary = (r: { id: number; name: string; description: string; category: string; labelWidth: number; labelHeight: number; updatedAt: Date }): TemplateSummary =>
  ({ id: r.id, name: r.name, description: r.description, category: r.category, labelWidth: r.labelWidth, labelHeight: r.labelHeight, updatedAt: r.updatedAt.toISOString() });

/** True when the user is a Sinosbyte administrator (role platform_admin; users.is_admin mirrors it). */
export async function isAdmin(userId: number): Promise<boolean> {
  const rows = await getDb().select({ role: usersTable.role }).from(usersTable).where(eq(usersTable.id, userId));
  return rows[0]?.role === 'platform_admin';
}

export async function listTemplates(): Promise<TemplateSummary[]> {
  const rows = await getDb().select(summaryColumns).from(templatesTable).orderBy(asc(templatesTable.name));
  return rows.map(toSummary);
}

export async function getTemplate(id: number): Promise<TemplateDetail | undefined> {
  const rows = await getDb().select().from(templatesTable).where(eq(templatesTable.id, id));
  const r = rows[0];
  if (!r) return undefined;
  return { ...toSummary(r), zpl: r.zpl, elements: r.elementsJson as Element[] };
}

/** Throws TEMPLATE_NAME_TAKEN when another template already has the name. */
export async function createTemplate(
  userId: number, name: string, description: string, payload: TemplatePayload,
  category: TemplateCategory = DEFAULT_TEMPLATE_CATEGORY,
): Promise<{ id: number }> {
  try {
    return await getDb().transaction(async tx => {
      const rows = await tx.insert(templatesTable).values({
        name,
        description,
        category,
        zpl: payload.zpl,
        elementsJson: payload.elements,
        labelWidth: payload.labelWidth,
        labelHeight: payload.labelHeight,
        createdBy: userId,
      }).returning({ id: templatesTable.id });
      await recordAudit(tx, { action: 'template.created', companyId: currentCompanyId(),
        target: { type: 'template', id: rows[0].id, name }, details: { category } });
      return { id: rows[0].id };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new Error('TEMPLATE_NAME_TAKEN');
    throw e;
  }
}

/** Changes the name, description and category of a template and, when given, replaces its label. */
export async function updateTemplate(
  id: number,
  fields: { name?: string; description?: string; category?: TemplateCategory },
  payload?: TemplatePayload,
): Promise<boolean> {
  try {
    return await getDb().transaction(async tx => {
      const [before] = await tx.select({ name: templatesTable.name }).from(templatesTable).where(eq(templatesTable.id, id));
      const rows = await tx.update(templatesTable).set({
        ...fields,
        ...(payload && {
          zpl: payload.zpl,
          elementsJson: payload.elements,
          labelWidth: payload.labelWidth,
          labelHeight: payload.labelHeight,
        }),
        updatedAt: new Date(),
      }).where(eq(templatesTable.id, id)).returning({ id: templatesTable.id, name: templatesTable.name });
      if (rows.length === 0) return false;
      const details: Record<string, string | boolean> = { label: !!payload };
      if (fields.name !== undefined && before && fields.name !== before.name) { details.from = before.name; details.to = fields.name; }
      if (fields.category !== undefined) details.category = fields.category;
      await recordAudit(tx, { action: 'template.updated', companyId: currentCompanyId(),
        target: { type: 'template', id, name: rows[0].name }, details });
      return true;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new Error('TEMPLATE_NAME_TAKEN');
    throw e;
  }
}

export async function deleteTemplate(id: number): Promise<boolean> {
  return getDb().transaction(async tx => {
    const rows = await tx.delete(templatesTable).where(eq(templatesTable.id, id))
      .returning({ id: templatesTable.id, name: templatesTable.name });
    if (rows.length === 0) return false;
    await recordAudit(tx, { action: 'template.deleted', companyId: currentCompanyId(), target: { type: 'template', id, name: rows[0].name } });
    return true;
  });
}
