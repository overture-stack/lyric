import type { Response } from 'express';
import JSZip from 'jszip';

import { createDataFileTemplate } from '@overture-stack/lectern-client';

import { BaseDependencies } from '../config/config.js';
import type { AuthConfig } from '../middleware/auth.js';
import type { DictionaryResponse, RegisterDictionaryResult } from '../schemas/dictionary.js';
import dictionarySvc from '../services/dictionaryService.js';
import { isUserAdmin } from '../utils/authUtils.js';
import { createDictionaryResponse } from '../utils/dictionaryUtils.js';
import { Forbidden, NotFound } from '../utils/errors.js';
import { validateRequest } from '../utils/requestValidation.js';
import { resolveCategoryId } from '../utils/resolveCategoryId.js';
import {
	dictionaryByCategoryRequestSchema,
	dictionaryRegisterRequestSchema,
	downloadDataFileTemplatesSchema,
} from '../utils/schemas.js';

/**
 * Creates the handlers for dictionary requests.
 */
const controller = ({
	authConfig,
	baseDependencies: dependencies,
}: {
	authConfig: AuthConfig;
	baseDependencies: BaseDependencies;
}) => {
	const dictionaryService = dictionarySvc(dependencies);
	const { logger } = dependencies;
	const LOG_MODULE = 'DICTIONARY_CONTROLLER';
	return {
		/** Requires an administrator while `authConfig` enables auth. */
		registerDictionary: validateRequest(
			dictionaryRegisterRequestSchema,
			async (req, res: Response<RegisterDictionaryResult>, next) => {
				try {
					if (authConfig.enabled && !isUserAdmin(req.user)) {
						throw new Forbidden('Registering a dictionary requires an administrator');
					}

					const alias = req.body.alias;
					const categoryName = req.body.categoryName;
					const dictionaryName = req.body.dictionaryName;
					const dictionaryVersion = req.body.dictionaryVersion;
					const defaultCentricEntity = req.body.defaultCentricEntity;
					const forceRegistration = req.query.force?.toLowerCase() === 'true';
					const user = req.user;

					logger.info(
						LOG_MODULE,
						`Register Dictionary Request categoryName '${categoryName}' name '${dictionaryName}' version '${dictionaryVersion}'`,
					);

					const { dictionary, category, migrationId } = await dictionaryService.register({
						alias,
						categoryName,
						dictionaryName,
						dictionaryVersion,
						defaultCentricEntity,
						username: user?.username,
						forceRegistration,
					});

					logger.info(LOG_MODULE, `Register Dictionary completed!`);

					const result: RegisterDictionaryResult = {
						alias: category.alias ?? undefined,
						categoryId: category.id,
						categoryName: category.name,
						name: dictionary.name,
						version: dictionary.version,
						migrationId,
					};
					return res.send(result);
				} catch (error) {
					next(error);
				}
			},
		),
		downloadDataFileTemplates: validateRequest(downloadDataFileTemplatesSchema, async (req, res, next) => {
			try {
				const { fileType } = req.query;
				const categoryId = await resolveCategoryId(dependencies, req.params.categoryId);
				if (categoryId === undefined) {
					throw new NotFound(`Category '${req.params.categoryId}' not found`);
				}

				const dictionary = await dictionaryService.getActiveDictionaryByCategory(categoryId);

				if (!dictionary) {
					throw new NotFound(`Dictionary with categoryId "${categoryId}" not found.`);
				}

				const zip = new JSZip();
				for (const schema of dictionary.dictionary || []) {
					const template = createDataFileTemplate(schema, fileType ? { fileType } : undefined);
					zip.file(template.fileName, template.content);
				}

				const zipContent = await zip.generateAsync({ type: 'nodebuffer' });

				res.set({
					'Content-Disposition': `attachment; filename=${dictionary.name}_${categoryId}_templates.zip`,
					'Content-Type': 'application/zip',
				});

				return res.status(200).send(zipContent);
			} catch (error) {
				logger.error(LOG_MODULE, 'Error generating dictionary templates', error);
				next(error);
			}
		}),
		getDictionaryJson: validateRequest(
			dictionaryByCategoryRequestSchema,
			async (req, res: Response<DictionaryResponse>, next) => {
				try {
					const categoryIdParam = req.params.categoryId;
					const categoryId = await resolveCategoryId(dependencies, categoryIdParam);
					if (categoryId === undefined) {
						throw new NotFound(`Category '${categoryIdParam}' not found`);
					}

					const dictionary = await dictionaryService.getActiveDictionaryByCategory(categoryId);
					if (!dictionary) {
						throw new NotFound(`Dictionary with categoryId "${categoryId}" not found.`);
					}
					const formattedDictionary = await dictionaryService.fetchDictionaryByVersion(
						dictionary.name,
						dictionary.version,
					);

					return res.send(createDictionaryResponse(formattedDictionary));
				} catch (error) {
					logger.error(LOG_MODULE, 'Error fetching schema', error);
					next(error);
				}
			},
		),
	};
};

export default controller;
