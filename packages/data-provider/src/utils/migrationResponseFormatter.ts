import type { MigrationRecordWithRelations } from '../repository/dictionaryMigrationRepository.js';
import type { MigrationAuditRecord, MigrationSummaryResponse } from '../schemas/migration.js';
import type { AuditRepositoryRecord } from './types.js';

export type MigrationSummary = MigrationRecordWithRelations & {
	invalidRecords?: number;
};

/**
 * Converts a migration summary, as read from the database, to its form in API responses. Dates become ISO 8601
 * strings, and values holding `null` are left out of the result.
 */
// Nested objects are copied field by field, so that fields added to the repository records are not sent
export const formatMigrationSummary = (migration: MigrationSummary): MigrationSummaryResponse => ({
	id: migration.id,
	category: { id: migration.category.id, name: migration.category.name },
	fromDictionary: migration.fromDictionary
		? { name: migration.fromDictionary.name, version: migration.fromDictionary.version }
		: undefined,
	toDictionary: migration.toDictionary
		? { name: migration.toDictionary.name, version: migration.toDictionary.version }
		: undefined,
	submissionId: migration.submissionId,
	invalidRecords: migration.invalidRecords,
	status: migration.status,
	retries: migration.retries,
	createdAt: migration.createdAt?.toISOString(),
	createdBy: migration.createdBy ?? undefined,
	updatedAt: migration.updatedAt?.toISOString(),
	updatedBy: migration.updatedBy ?? undefined,
});

/**
 * Converts an audit record of a migration, as read from the database, to its form in API responses. `createdAt`
 * becomes an ISO 8601 string, and values holding `null` are left out of the result.
 */
export const formatMigrationAuditRecord = (record: AuditRepositoryRecord): MigrationAuditRecord => ({
	entityName: record.entityName,
	dataDiff: record.dataDiff ?? undefined,
	errors: record.errors ?? undefined,
	newDataIsValid: record.newDataIsValid,
	oldDataIsValid: record.oldDataIsValid,
	organization: record.organization,
	systemId: record.systemId,
	createdAt: record.createdAt?.toISOString(),
	createdBy: record.createdBy ?? undefined,
});
