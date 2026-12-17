import type { DataRecord } from '@overture-stack/lectern-client';
import type { SubmittedData } from '@overture-stack/lyric-data-model/models';

import type { BaseDependencies } from '../../config/config.js';
import createSubmittedRepository from '../../repository/submittedRepository.js';
import type { SchemaChildNode } from '../../utils/dictionarySchemaRelations.js';
import { mergeSubmittedDataAndDeduplicateById } from '../../utils/submittedDataUtils.js';

const searchDataRelations = (dependencies: BaseDependencies) => {
	const LOG_MODULE = 'SEARCH_DATA_RELATIONS_SERVICE';
	const submittedDataRepository = createSubmittedRepository(dependencies);
	const { logger } = dependencies;
	/**
	 * This function uses a dictionary children relations to query recursivaly
	 * to return all SubmittedData that relates, within the record's category and organization
	 * @param input
	 * @param {number} input.categoryId
	 * @param {DataRecord} input.data
	 * @param {Record<string, SchemaChildNode[]>} input.dictionaryRelations
	 * @param {string} input.entityName
	 * @param {string} input.organization
	 * @param {string} input.systemId
	 * @returns {Promise<SubmittedData[]>}
	 */
	const searchDirectDependents = async ({
		categoryId,
		data,
		dictionaryRelations,
		entityName,
		organization,
		systemId,
	}: {
		categoryId: number;
		data: DataRecord;
		dictionaryRelations: Record<string, SchemaChildNode[]>;
		entityName: string;
		organization: string;
		systemId: string;
	}): Promise<SubmittedData[]> => {
		const { getSubmittedDataFiltered } = submittedDataRepository;

		// Check if entity has children relationships
		const entityRelations = dictionaryRelations[entityName];
		if (entityRelations) {
			// Array that represents the children fields to filter

			const filterData: { entityName: string; dataField: string; dataValue: string | undefined }[] = Object.values(
				entityRelations,
			)
				.filter((childNode) => childNode.parent?.fieldName)
				.map((childNode) => ({
					entityName: childNode.schemaName,
					dataField: childNode.fieldName,
					dataValue: data[childNode.parent!.fieldName]?.toString(),
				}));

			if (filterData.length === 0) {
				return [];
			}

			logger.debug(
				LOG_MODULE,
				`Entity '${entityName}' has following dependencies filter'${JSON.stringify(filterData)}'`,
			);

			const directDependents = await getSubmittedDataFiltered(categoryId, organization, filterData);

			const additionalDepend = (
				await Promise.all(
					directDependents.map((record) =>
						searchDirectDependents({
							categoryId,
							data: record.data,
							dictionaryRelations,
							entityName: record.entityName,
							organization: record.organization,
							systemId: record.systemId,
						}),
					),
				)
			).flatMap((item) => item);

			const uniqueDependents = mergeSubmittedDataAndDeduplicateById(directDependents, additionalDepend);

			logger.info(LOG_MODULE, `Found '${uniqueDependents.length}' records depending on system ID '${systemId}'`);

			return uniqueDependents;
		}

		// return empty array when no dependents for this record
		return [];
	};

	return { searchDirectDependents };
};

export default searchDataRelations;
