import { and, count, eq, inArray, or, SQL, sql } from 'drizzle-orm/sql';

import type { DictionaryValidationRecordErrorDetails } from '@overture-stack/lectern-client';
import {
	auditSubmittedData,
	type DataDiff,
	NewAuditSubmittedData,
	NewSubmittedData,
	SubmittedData,
	submittedData,
} from '@overture-stack/lyric-data-model/models';

import { BaseDependencies } from '../config/config.js';
import { ServiceUnavailable } from '../utils/errors.js';
import { AUDIT_ACTION, PaginationOptions, SubmittedDataResponse } from '../utils/types.js';
import type { BooleanTrueObject, RepositoryTransaction } from './types.js';

/**
 * Builds a filter comparing a JSONB data field against a value, binding both as query
 * parameters rather than splicing them into the SQL text.
 */
export const buildDataFieldFilter = (dataField: string, dataValue: string | undefined): SQL<unknown> => {
	const jsonbField = sql`${sql.raw(submittedData.data.name)} ->> ${dataField}`;
	return inArray(jsonbField, [String(dataValue)]);
};

const repository = (dependencies: BaseDependencies) => {
	const LOG_MODULE = 'SUBMITTEDDATA_REPOSITORY';
	const { db, logger, features } = dependencies;

	const BATCH_SIZE = 500 as const;

	const auditDeleteSubmittedData = async (
		input: {
			recordDeleted: SubmittedData;
			diff: DataDiff;
			submissionId: number;
			username: string;
		},
		tx?: RepositoryTransaction<SubmittedData>,
	) => {
		const { recordDeleted, diff, submissionId, username } = input;
		const newAudit: NewAuditSubmittedData = {
			action: AUDIT_ACTION.Values.DELETE,
			dictionaryCategoryId: recordDeleted.dictionaryCategoryId,
			entityName: recordDeleted.entityName,
			lastValidSchemaId: recordDeleted.lastValidSchemaId,
			newDataIsValid: false,
			dataDiff: diff,
			oldDataIsValid: recordDeleted.isValid,
			organization: recordDeleted.organization,
			originalSchemaId: recordDeleted.originalSchemaId,
			submissionId: submissionId,
			systemId: recordDeleted.systemId,
			createdAt: new Date(),
			createdBy: username,
		};
		return await (tx || db).insert(auditSubmittedData).values(newAudit);
	};

	const auditUpdateSubmittedData = async (
		{
			dataDiff,
			oldIsValid,
			recordUpdated,
			submissionId,
			isMigration,
			errors,
		}: {
			dataDiff: DataDiff;
			oldIsValid: boolean;
			recordUpdated: SubmittedData;
			submissionId: number;
			isMigration: boolean;
			errors?: DictionaryValidationRecordErrorDetails[];
		},
		tx?: RepositoryTransaction<SubmittedData>,
	) => {
		const newAudit: NewAuditSubmittedData = {
			action: isMigration ? AUDIT_ACTION.Values.MIGRATION : AUDIT_ACTION.Values.UPDATE,
			dictionaryCategoryId: recordUpdated.dictionaryCategoryId,
			entityName: recordUpdated.entityName,
			errors,
			lastValidSchemaId: recordUpdated.lastValidSchemaId,
			newDataIsValid: recordUpdated.isValid,
			dataDiff: dataDiff,
			oldDataIsValid: oldIsValid,
			organization: recordUpdated.organization,
			originalSchemaId: recordUpdated.originalSchemaId,
			submissionId: submissionId,
			systemId: recordUpdated.systemId,
			createdAt: new Date(),
			createdBy: recordUpdated.updatedBy,
		};
		return await (tx || db).insert(auditSubmittedData).values(newAudit);
	};

	const paginatedColumns: BooleanTrueObject = {
		entityName: true,
		data: true,
		organization: true,
		isValid: true,
		systemId: true,
	};

	/**
	 * Build a SQL object to search submitted data by entity Name
	 * @param {string[]} entityNameArray
	 * @returns {SQL<unknown> | undefined}
	 */
	const filterByEntityNameArray = (entityNameArray?: string[]): SQL<unknown> | undefined => {
		if (Array.isArray(entityNameArray)) {
			return or(
				...entityNameArray
					.filter((entity) => entity !== undefined)
					.map((entity) => eq(submittedData.entityName, entity.trim())),
			);
		}
		return undefined;
	};

	const filterByOrganizationArray = (organizationArray?: string[]): SQL<unknown> | undefined => {
		if (Array.isArray(organizationArray)) {
			return or(
				...organizationArray
					.filter((org) => org !== undefined)
					.map((org) => eq(submittedData.organization, org.trim())),
			);
		}
		return undefined;
	};

	return {
		/**
		 * Deletes a submitted data record(s) by its system ID, logs the deletion, and optionally audits the deletion if auditing is enabled.
		 * @param params The parameters for the deletion operation.
		 * @param params.diff The difference between the old and new data, used for auditing
		 * @param params.submissionId The ID of the Submission associated with the record
		 * @param params.systemId The unique identifier of the record to delete
		 * @param params.username The name of the user performing the deletion
		 * @param tx The transaction to use for the operation, optional
		 * @returns The deleted record
		 */
		deleteBySystemId: async (
			params:
				| { diff: DataDiff; submissionId: number; systemId: string; username: string }
				| { diff: DataDiff; submissionId: number; systemId: string; username: string }[],
			tx?: RepositoryTransaction<SubmittedData>,
		) => {
			const rows = Array.isArray(params) ? params : [params];

			const result: SubmittedData[] = [];

			for (let i = 0; i < rows.length; i += BATCH_SIZE) {
				const batch = rows.slice(i, i + BATCH_SIZE);

				const systemIds = batch.map((p) => p.systemId);

				const deletedRecords = await (tx || db)
					.delete(submittedData)
					.where(inArray(submittedData.systemId, systemIds))
					.returning();
				logger.info(
					LOG_MODULE,
					`Deleted ${deletedRecords.length} SubmittedData record(s) with system ID(s): [${systemIds.join(', ')}]`,
				);
				result.push(...deletedRecords);

				if (features?.audit?.enabled) {
					await Promise.all(
						batch.map((row) => {
							const record = deletedRecords.find((r) => r.systemId === row.systemId);
							if (!record) {
								return Promise.resolve();
							}
							return auditDeleteSubmittedData(
								{ recordDeleted: record, submissionId: row.submissionId, diff: row.diff, username: row.username },
								tx,
							);
						}),
					);
				}
			}

			return result;
		},

		/**
		 * Save new SubmittedData in Database
		 * @param data A SubmittedData object or array to be saved
		 * @param tx The transaction to use for the operation, optional
		 * @returns The created SubmittedData
		 */
		save: async (
			data: NewSubmittedData | NewSubmittedData[],
			tx?: RepositoryTransaction<SubmittedData>,
		): Promise<{ id: number } | { id: number }[]> => {
			const rows = Array.isArray(data) ? data : [data];

			const savedRecords: { id: number }[] = [];

			try {
				for (let i = 0; i < rows.length; i += BATCH_SIZE) {
					const batch = rows.slice(i, i + BATCH_SIZE);
					const savedSubmittedData = await (tx || db)
						.insert(submittedData)
						.values(batch)
						.returning({ id: submittedData.id });

					savedRecords.push(...savedSubmittedData);
				}
				logger.debug(LOG_MODULE, `Submitted ${savedRecords.length} record(s) successfully`);
				if (Array.isArray(data)) {
					return savedRecords;
				}
				if (!savedRecords[0]) {
					throw new Error('Failed to insert SubmittedData, no row returned');
				}
				return savedRecords[0];
			} catch (error) {
				logger.error(LOG_MODULE, `Failed submitting ${rows.length} record(s)`, error);
				throw error;
			}
		},

		/**
		 * Returns a list of all organizations found by category ID
		 * @param {number} categoryId
		 * @returns
		 */
		getAllOrganizationsByCategoryId: async (categoryId: number): Promise<string[]> => {
			try {
				const resultQuery = await db
					.selectDistinct({ organization: submittedData.organization })
					.from(submittedData)
					.where(eq(submittedData.dictionaryCategoryId, categoryId))
					.orderBy(submittedData.organization);

				return resultQuery.map((record) => record.organization);
			} catch (error) {
				logger.error(LOG_MODULE, `Failed querying SubmittedData with categoryId '${categoryId}'`, error);
				throw new ServiceUnavailable();
			}
		},

		/**
		 * Find SubmittedData by category ID and organization
		 * @param {number} categoryId Category ID
		 * @param {string} organization Organization Name
		 * @returns The SubmittedData found
		 */
		getSubmittedDataByCategoryIdAndOrganization: async (
			categoryId: number,
			organization: string,
		): Promise<SubmittedData[]> => {
			try {
				return await db.query.submittedData.findMany({
					where: and(eq(submittedData.dictionaryCategoryId, categoryId), eq(submittedData.organization, organization)),
				});
			} catch (error) {
				logger.error(LOG_MODULE, `Failed querying SubmittedData with categoryId '${categoryId}'`, error);
				throw new ServiceUnavailable();
			}
		},

		/**
		 * Find SubmittedData by category ID with pagination
		 * @param {number} categoryId Category ID
		 * @param {PaginationOptions} paginationOptions Pagination properties
		 * @param {object} filter Filter Options
		 * @param {string[] | undefined} filter.entityNames Array of entity names to filter
		 * @param {string[] | undefined} filter.organizations Array of organizations to filter
		 * @returns The SubmittedData found
		 */
		getSubmittedDataByCategoryIdPaginated: async (
			categoryId: number,
			paginationOptions: PaginationOptions,
			filter?: { entityNames?: string[]; organizations?: string[] },
		): Promise<SubmittedDataResponse[]> => {
			const { page, pageSize } = paginationOptions;

			const filterEntityNameSql = filterByEntityNameArray(filter?.entityNames);
			const filterOrganizationSql = filterByOrganizationArray(filter?.organizations);

			try {
				return await db.query.submittedData.findMany({
					where: and(eq(submittedData.dictionaryCategoryId, categoryId), filterEntityNameSql, filterOrganizationSql),
					columns: paginatedColumns,
					orderBy: (submittedData, { asc }) => [asc(submittedData.entityName), asc(submittedData.id)],
					limit: pageSize,
					offset: (page - 1) * pageSize,
				});
			} catch (error) {
				logger.error(LOG_MODULE, `Failed querying SubmittedData with categoryId '${categoryId}'`, error);
				throw new ServiceUnavailable();
			}
		},

		/**
		 * Find SubmittedData by category ID and Organization with pagination
		 * @param {number} categoryId Category ID
		 * @param {string} organization Organization Name
		 * @param {PaginationOptions} paginationOptions Pagination properties
		 * @param {object} filter Filter Options
		 * @param {SQL | undefined} filter.sql SQL command to filter
		 * @param {string[] | undefined} filter.entityNames Array of entity names to filter
		 * @returns The SubmittedData found
		 */
		getSubmittedDataByCategoryIdAndOrganizationPaginated: async (
			categoryId: number,
			organization: string,
			paginationOptions: PaginationOptions,
			filter?: { sql?: SQL; entityNames?: string[] },
		): Promise<SubmittedDataResponse[]> => {
			const { page, pageSize } = paginationOptions;

			const filterEntityNameSql = filterByEntityNameArray(filter?.entityNames);

			try {
				return await db.query.submittedData.findMany({
					where: and(
						eq(submittedData.dictionaryCategoryId, categoryId),
						eq(submittedData.organization, organization),
						filter?.sql,
						filterEntityNameSql,
					),
					columns: paginatedColumns,
					orderBy: (submittedData, { asc }) => [asc(submittedData.entityName), asc(submittedData.id)],
					limit: pageSize,
					offset: (page - 1) * pageSize,
				});
			} catch (error) {
				logger.error(
					LOG_MODULE,
					`Failed querying SubmittedData with categoryId '${categoryId}' organization '${organization}'`,
					error,
				);
				throw new ServiceUnavailable();
			}
		},

		/**
		 * Counts the total of records found by Category and Organization
		 * @param {number} categoryId Category ID
		 * @param {string} organization Organization Name
		 * @param {object} filter Filter Options
		 * @param {SQL | undefined} filter.sql SQL command to filter
		 * @param {string[] | undefined} filter.entityNames Array of entity names to filter
		 * @returns Total number of recourds
		 */
		getTotalRecordsByCategoryIdAndOrganization: async (
			categoryId: number,
			organization: string,
			filter?: { sql?: SQL; entityNames?: string[] },
		): Promise<number> => {
			const filterEntityNameSql = filterByEntityNameArray(filter?.entityNames);

			try {
				const [resultCount] = await db
					.select({ total: count() })
					.from(submittedData)
					.where(
						and(
							eq(submittedData.dictionaryCategoryId, categoryId),
							eq(submittedData.organization, organization),
							filter?.sql,
							filterEntityNameSql,
						),
					);

				if (!resultCount) {
					throw new Error('Unexpected empty result from COUNT query for submittedData; expected one row');
				}

				return resultCount.total;
			} catch (error) {
				logger.error(
					LOG_MODULE,
					`Failed counting SubmittedData with categoryId '${categoryId}' organization '${organization}'`,
					error,
				);
				throw new ServiceUnavailable();
			}
		},

		/**
		 * Counts the total of records found by Category
		 * @param {number} categoryId Category ID
		 * @param {object} filter Filter options
		 * @param {SQL | undefined} filter.sql SQL command
		 * @param {string[] | undefined} filter.entityNames Array of entity names to filter
		 * @param {string[] | undefined} filter.organizations Organization name to filter
		 * @returns Total number of recourds
		 */
		getTotalRecordsByCategoryId: async (
			categoryId: number,
			filter?: { sql?: SQL; entityNames?: string[]; organizations?: string[] },
		): Promise<number> => {
			const filterEntityNameSql = filterByEntityNameArray(filter?.entityNames);
			const filterOrganizationSql = filterByOrganizationArray(filter?.organizations);
			try {
				const resultCount = await db
					.select({ total: count() })
					.from(submittedData)
					.where(and(eq(submittedData.dictionaryCategoryId, categoryId), filterEntityNameSql, filterOrganizationSql));
				return resultCount[0]?.total ?? 0;
			} catch (error) {
				logger.error(LOG_MODULE, `Failed counting SubmittedData with categoryId '${categoryId}'`, error);
				throw new ServiceUnavailable();
			}
		},

		/**
		 * Update a SubmittedData record in database
		 * @param submittedDataId Submitted Data ID
		 * @param data Set fields to update
		 * @param audit.dataDiff Difference before and after the update
		 * @param audit.errors Audit errors, if any
		 * @param audit.isMigration Whether the update is part of a migration
		 * @param audit.oldIsValid Previous isValid value
		 * @param audit.submissionId Submission ID
		 * @param tx The transaction to use for the operation, optional
		 * @returns An updated record
		 */
		update: async (
			params:
				| {
						submittedDataId: number;
						data: Partial<SubmittedData>;
						audit: {
							dataDiff: DataDiff;
							errors?: DictionaryValidationRecordErrorDetails[];
							isMigration: boolean;
							oldIsValid: boolean;
							submissionId: number;
						};
				  }
				| {
						submittedDataId: number;
						data: Partial<SubmittedData>;
						audit: {
							dataDiff: DataDiff;
							errors?: DictionaryValidationRecordErrorDetails[];
							isMigration: boolean;
							oldIsValid: boolean;
							submissionId: number;
						};
				  }[],
			tx?: RepositoryTransaction<SubmittedData>,
		): Promise<SubmittedData | SubmittedData[]> => {
			const updates = Array.isArray(params) ? params : [params];

			try {
				const updatedRecords: SubmittedData[] = [];
				for (const u of updates) {
					const [updatedRecord] = await (tx || db)
						.update(submittedData)
						.set({ ...u.data, updatedAt: new Date() })
						.where(eq(submittedData.id, u.submittedDataId))
						.returning();
					if (!updatedRecord) {
						throw new Error(`Failed to update SubmittedData with id '${u.submittedDataId}', no row returned`);
					}
					updatedRecords.push(updatedRecord);

					if (features?.audit?.enabled) {
						await auditUpdateSubmittedData(
							{
								dataDiff: u.audit.dataDiff,
								errors: u.audit.errors,
								isMigration: u.audit.isMigration,
								oldIsValid: u.audit.oldIsValid,
								recordUpdated: updatedRecord,
								submissionId: u.audit.submissionId,
							},
							tx,
						);
					}
				}

				if (Array.isArray(params)) {
					return updatedRecords;
				}
				if (!updatedRecords[0]) {
					throw new Error('Failed to update SubmittedData, no row returned');
				}
				return updatedRecords[0];
			} catch (error) {
				logger.error(LOG_MODULE, `Failed updating SubmittedData`, error);
				throw new ServiceUnavailable();
			}
		},

		/**
		 * Query to retrieve an unique SubmittedData record searching by System ID
		 * Returns a SubmittedData record if found. Otherwise returns undefined
		 * @param {string} systemId
		 * @returns {Promise<SubmittedData | undefined>}
		 */
		getSubmittedDataBySystemId: async (systemId: string): Promise<SubmittedData | undefined> => {
			try {
				return await db.query.submittedData.findFirst({
					where: eq(submittedData.systemId, systemId),
				});
			} catch (error) {
				logger.error(LOG_MODULE, `Failed querying SubmittedData by systemId '${systemId}'`, error);
				throw new ServiceUnavailable();
			}
		},

		/**
		 * Query to retrieve the SubmittedData records matching any of the given System IDs
		 * - System IDs with no SubmittedData record are left out of the result, and an empty list returns no records
		 * - The System IDs are queried in batches, each in its own query, so the result is not read from a single
		 *   snapshot of the data
		 * @throws {ServiceUnavailable} When a query fails
		 */
		getSubmittedDataBySystemIds: async (systemIds: string[]): Promise<SubmittedData[]> => {
			const result: SubmittedData[] = [];
			try {
				for (let i = 0; i < systemIds.length; i += BATCH_SIZE) {
					const batch = systemIds.slice(i, i + BATCH_SIZE);
					const foundRecords = await db.query.submittedData.findMany({
						where: inArray(submittedData.systemId, batch),
					});
					result.push(...foundRecords);
				}
				return result;
			} catch (error) {
				logger.error(LOG_MODULE, `Failed querying SubmittedData by '${systemIds.length}' systemIds`, error);
				throw new ServiceUnavailable();
			}
		},

		/**
		 * Query to retrieve submitted data filtered by JSONB field in a category and organization
		 * Returns an array of SubmittedData records found or an empty array if there are no matching records
		 * @param {number} categoryId Only records of this category are matched
		 * @param {string} organization
		 * @param {Object} filterData
		 * @param {string} filterData.entityName
		 * @param {string} filterData.dataField
		 * @param {string | undefined} filterData.dataValue
		 * @returns {Promise<SubmittedData[]>}
		 */
		getSubmittedDataFiltered: async (
			categoryId: number,
			organization: string,
			filterData: {
				entityName: string;
				dataField: string;
				dataValue: string | undefined;
			}[],
		): Promise<SubmittedData[]> => {
			const sqlDataFilter = filterData.map((filter) => {
				return and(
					buildDataFieldFilter(filter.dataField, filter.dataValue),
					eq(submittedData.entityName, filter.entityName),
				);
			});

			try {
				return await db.query.submittedData.findMany({
					where: and(
						or(...sqlDataFilter),
						eq(submittedData.dictionaryCategoryId, categoryId),
						eq(submittedData.organization, organization),
					),
				});
			} catch (error) {
				logger.error(LOG_MODULE, `Failed querying SubmittedData`, error);
				throw new ServiceUnavailable();
			}
		},
	};
};

export default repository;
