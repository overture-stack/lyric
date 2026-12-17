import type { Response } from 'express';

import { BaseDependencies } from '../config/config.js';
import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE } from '../config/pagination.js';
import createCategoryService from '../services/categoryService.js';
import createMigrationService from '../services/migrationService.js';
import type { PaginatedResponse } from '../schemas/common.js';
import type { MigrationAuditRecord, MigrationSummaryResponse } from '../schemas/migration.js';
import { NotFound } from '../utils/errors.js';
import { formatMigrationSummary } from '../utils/migrationResponseFormatter.js';
import { validateRequest } from '../utils/requestValidation.js';
import {
	migrationByIdRequestSchema,
	migrationDataRequestSchema,
	migrationsByCategoryIdRequestSchema,
} from '../utils/schemas.js';

const controller = (dependencies: BaseDependencies) => {
	const migrationService = createMigrationService(dependencies);
	const categoryService = createCategoryService(dependencies);
	const { logger } = dependencies;
	const LOG_MODULE = 'MIGRATION_CONTROLLER';

	return {
		getMigrationById: validateRequest(migrationByIdRequestSchema, async (req, res: Response<MigrationSummaryResponse>, next) => {
			try {
				const migrationId = Number(req.params.migrationId);

				logger.info(LOG_MODULE, `Request Migration id '${migrationId}'`);

				const migrationResult = await migrationService.getMigrationById(migrationId);

				if (!migrationResult) {
					const message = `Migration with id '${migrationId}' not found`;
					logger.info(LOG_MODULE, message);
					throw new NotFound(message);
				}
				return res.status(200).json(formatMigrationSummary(migrationResult));
			} catch (error) {
				next(error);
			}
		}),
		getMigrationsByCategoryId: validateRequest(migrationsByCategoryIdRequestSchema, async (req, res: Response<PaginatedResponse<MigrationSummaryResponse>>, next) => {
			try {
				const categoryIdOrAlias = req.params.categoryId;
				const page = parseInt(String(req.query.page)) || DEFAULT_PAGE;
				const pageSize = parseInt(String(req.query.pageSize)) || DEFAULT_PAGE_SIZE;

				logger.info(LOG_MODULE, `Request Migrations by category Id '${categoryIdOrAlias}'`);

				const categoryExists = await categoryService.getDetails(categoryIdOrAlias);
				if (!categoryExists) {
					const message = `Category with id '${categoryIdOrAlias}' not found`;
					logger.info(LOG_MODULE, message);
					throw new NotFound(message);
				}

				const migrationsResult = await migrationService.getMigrationsByCategoryId(categoryExists.id, {
					page,
					pageSize,
				});

				const response = {
					pagination: {
						currentPage: page,
						pageSize: pageSize,
						totalPages: Math.ceil(migrationsResult.metadata.totalRecords / pageSize),
						totalRecords: migrationsResult.metadata.totalRecords,
					},
					records: migrationsResult.result.map(formatMigrationSummary),
				};

				return res.status(200).json(response);
			} catch (error) {
				next(error);
			}
		}),
		getMigrationRecords: validateRequest(migrationDataRequestSchema, async (req, res: Response<PaginatedResponse<MigrationAuditRecord>>, next) => {
			try {
				const migrationId = Number(req.params.migrationId);

				const page = parseInt(String(req.query.page)) || DEFAULT_PAGE;
				const pageSize = parseInt(String(req.query.pageSize)) || DEFAULT_PAGE_SIZE;
				const entityNames = req.query.entityNames;
				const organizations = req.query.organizations;
				const isInvalid = req.query.isInvalid === undefined ? undefined : req.query.isInvalid === 'true';

				logger.info(LOG_MODULE, `Request Data Migration id '${migrationId}'`);

				const migrationResult = await migrationService.getMigrationById(migrationId);

				if (!migrationResult) {
					const message = `Migration with id '${migrationId}' not found`;
					logger.info(LOG_MODULE, message);
					throw new NotFound(message);
				}

				const submissionRecords = await migrationService.getMigrationRecords(migrationId, {
					page,
					pageSize,
					entityNames,
					organizations,
					isInvalid,
				});

				const response = {
					pagination: {
						currentPage: page,
						pageSize: pageSize,
						totalPages: Math.ceil(submissionRecords.metadata.totalRecords / pageSize),
						totalRecords: submissionRecords.metadata.totalRecords,
					},
					records: submissionRecords.result,
				};

				return res.status(200).json(response);
			} catch (error) {
				next(error);
			}
		}),
	};
};

export default controller;
