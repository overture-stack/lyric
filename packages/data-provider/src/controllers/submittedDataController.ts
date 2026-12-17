import type { Response } from 'express';
import * as _ from 'lodash-es';

import { BaseDependencies } from '../config/config.js';
import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE } from '../config/pagination.js';
import { type AuthConfig, shouldBypassAuth } from '../middleware/auth.js';
import submittedDataService from '../services/submittedData/submmittedData.js';
import { getUserReadableOrganizations, hasUserReadAccess } from '../utils/authUtils.js';
import { parseSQON } from '../utils/parseSQON.js';
import { Forbidden, NotFound } from '../utils/errors.js';
import { asArray } from '../utils/formatUtils.js';
import { validateRequest } from '../utils/requestValidation.js';
import { resolveCategoryId } from '../utils/resolveCategoryId.js';
import {
	dataGetByCategoryRequestSchema,
	dataGetByOrganizationRequestSchema,
	dataGetByQueryRequestSchema,
	dataGetBySystemIdRequestSchema,
} from '../utils/schemas.js';
import { convertToViewType } from '../utils/submittedDataUtils.js';
import { type SubmittedDataPaginatedResponse, type SubmittedDataResponse, VIEW_TYPE } from '../utils/types.js';

const controller = ({
	baseDependencies,
	authConfig,
}: {
	baseDependencies: BaseDependencies;
	authConfig: AuthConfig;
}) => {
	const service = submittedDataService(baseDependencies);
	const { logger } = baseDependencies;
	const LOG_MODULE = 'SUBMITTED_DATA_CONTROLLER';
	const defaultView = VIEW_TYPE.Values.flat;

	return {
		getSubmittedDataByCategory: validateRequest(dataGetByCategoryRequestSchema, async (req, res: Response<SubmittedDataPaginatedResponse>, next) => {
			try {
				// Access is decided before the category is looked up, so a refused request gets the same answer
				// whether or not the category exists.
				const organizations = getUserReadableOrganizations(req, authConfig);
				const categoryId = await resolveCategoryId(baseDependencies, req.params.categoryId);
				if (categoryId === undefined) {
					throw new NotFound(`Category '${req.params.categoryId}' not found`);
				}

				// query params
				const entityName = asArray(req.query.entityName || []);
				const page = parseInt(String(req.query.page)) || DEFAULT_PAGE;
				const pageSize = parseInt(String(req.query.pageSize)) || DEFAULT_PAGE_SIZE;
				const view = convertToViewType(req.query.view) || defaultView;

				logger.info(
					LOG_MODULE,
					`Request Submitted Data on categoryId '${categoryId}'`,
					`pagination params: page '${page}' pageSize '${pageSize}'`,
					`view '${view}'`,
				);

				const submittedDataResult = await service.getSubmittedDataByCategory(
					categoryId,
					{ page, pageSize },
					{ entityName, view, organizations },
				);

				if (_.isEmpty(submittedDataResult.result)) {
					throw new NotFound('No Submitted Data found');
				}

				const response: SubmittedDataPaginatedResponse = {
					pagination: {
						currentPage: page,
						pageSize: pageSize,
						totalPages: Math.ceil(submittedDataResult.metadata.totalRecords / pageSize),
						totalRecords: submittedDataResult.metadata.totalRecords,
					},
					records: submittedDataResult.result,
				};

				return res.status(200).json(response);
			} catch (error) {
				next(error);
			}
		}),

		getSubmittedDataByOrganization: validateRequest(dataGetByOrganizationRequestSchema, async (req, res: Response<SubmittedDataPaginatedResponse>, next) => {
			try {
				const categoryId = await resolveCategoryId(baseDependencies, req.params.categoryId);
				if (categoryId === undefined) {
					throw new NotFound(`Category '${req.params.categoryId}' not found`);
				}
				const organization = req.params.organization;

				// query parameters
				const entityName = asArray(req.query.entityName || []);
				const page = parseInt(String(req.query.page)) || DEFAULT_PAGE;
				const pageSize = parseInt(String(req.query.pageSize)) || DEFAULT_PAGE_SIZE;
				const view = convertToViewType(String(req.query.view)) || defaultView;
				const user = req.user;

				logger.info(
					LOG_MODULE,
					`Request Submitted Data on categoryId '${categoryId}' and organization '${organization}'`,
					`pagination params: page '${page}' pageSize '${pageSize}'`,
					`view '${view}'`,
				);

				if (!shouldBypassAuth(req, authConfig) && !hasUserReadAccess(organization, user)) {
					throw new Forbidden(`User is not authorized to read submitted data for organization '${organization}'`);
				}

				const submittedDataResult = await service.getSubmittedDataByOrganization(
					categoryId,
					organization,
					{
						page,
						pageSize,
					},
					{ entityName, view },
				);

				if (submittedDataResult.metadata.errorMessage) {
					throw new NotFound(submittedDataResult.metadata.errorMessage);
				}

				const responsePaginated: SubmittedDataPaginatedResponse = {
					pagination: {
						currentPage: page,
						pageSize: pageSize,
						totalPages: Math.ceil(submittedDataResult.metadata.totalRecords / pageSize),
						totalRecords: submittedDataResult.metadata.totalRecords,
					},
					records: submittedDataResult.result,
				};

				return res.status(200).json(responsePaginated);
			} catch (error) {
				next(error);
			}
		}),

		getSubmittedDataByQuery: validateRequest(dataGetByQueryRequestSchema, async (req, res: Response<SubmittedDataPaginatedResponse>, next) => {
			try {
				const categoryId = await resolveCategoryId(baseDependencies, req.params.categoryId);
				if (categoryId === undefined) {
					throw new NotFound(`Category '${req.params.categoryId}' not found`);
				}
				const organization = req.params.organization;
				const sqon = parseSQON(req.body);

				// query parameters
				const entityName = asArray(req.query.entityName || []);
				const page = parseInt(String(req.query.page)) || DEFAULT_PAGE;
				const pageSize = parseInt(String(req.query.pageSize)) || DEFAULT_PAGE_SIZE;
				const user = req.user;

				logger.info(
					LOG_MODULE,
					'Request Query Submitted Data',
					`categoryId '${categoryId}'`,
					`organization '${organization}'`,
					`sqon '${JSON.stringify(sqon)}'`,
					`pagination params: page '${page}' pageSize '${pageSize}'`,
				);

				if (!shouldBypassAuth(req, authConfig) && !hasUserReadAccess(organization, user)) {
					throw new Forbidden(`User is not authorized to read submitted data for organization '${organization}'`);
				}

				const submittedDataResult = await service.getSubmittedDataByOrganization(
					categoryId,
					organization,
					{
						page,
						pageSize,
					},
					{ sqon, entityName, view: VIEW_TYPE.Values.flat },
				);

				if (submittedDataResult.metadata.errorMessage) {
					throw new NotFound(submittedDataResult.metadata.errorMessage);
				}

				const responsePaginated: SubmittedDataPaginatedResponse = {
					pagination: {
						currentPage: page,
						pageSize: pageSize,
						totalPages: Math.ceil(submittedDataResult.metadata.totalRecords / pageSize),
						totalRecords: submittedDataResult.metadata.totalRecords,
					},
					records: submittedDataResult.result,
				};

				return res.status(200).json(responsePaginated);
			} catch (error) {
				next(error);
			}
		}),
		getSubmittedDataBySystemId: validateRequest(dataGetBySystemIdRequestSchema, async (req, res: Response<SubmittedDataResponse>, next) => {
			try {
				const categoryId = await resolveCategoryId(baseDependencies, req.params.categoryId);
				if (categoryId === undefined) {
					throw new NotFound(`Category '${req.params.categoryId}' not found`);
				}
				const systemId = req.params.systemId;
				const view = convertToViewType(String(req.query.view)) || defaultView;
				const user = req.user;

				logger.info(
					LOG_MODULE,
					'Request Submitted Data',
					`categoryId '${categoryId}'`,
					`systemId '${systemId}'`,
					`params: view '${view}'`,
				);

				const submittedDataResult = await service.getSubmittedDataBySystemId(categoryId, systemId, {
					view,
				});

				if (submittedDataResult.metadata.errorMessage) {
					throw new NotFound(submittedDataResult.metadata.errorMessage);
				}

				if (
					!shouldBypassAuth(req, authConfig) &&
					!hasUserReadAccess(submittedDataResult.result?.organization || '', user)
				) {
					throw new Forbidden(
						`User is not authorized to read submitted data for organization '${submittedDataResult.result?.organization}'`,
					);
				}

				return res.status(200).json(submittedDataResult.result);
			} catch (error) {
				next(error);
			}
		}),
		getSubmittedDataByCategoryStream: validateRequest(dataGetByCategoryRequestSchema, async (req, res, next) => {
			try {
				// Access is decided before the category is looked up, so a refused request gets the same answer
				// whether or not the category exists.
				const organizations = getUserReadableOrganizations(req, authConfig);
				const categoryId = await resolveCategoryId(baseDependencies, req.params.categoryId);
				if (categoryId === undefined) {
					throw new NotFound(`Category '${req.params.categoryId}' not found`);
				}
				const entityName = asArray(req.query.entityName || []);
				const view = convertToViewType(String(req.query.view)) || defaultView;

				logger.info(LOG_MODULE, `Request stream for submitted data on categoryId '${categoryId}'`);

				res.setHeader('Transfer-Encoding', 'chunked');
				res.setHeader('Content-Type', 'application/x-ndjson');

				for await (const data of service.getSubmittedDataByCategoryStream(categoryId, {
					view,
					entityName,
					organizations,
				})) {
					res.write(JSON.stringify(data) + '\n');
				}

				res.end();
			} catch (error) {
				next(error);
			}
		}),
	};
};

export default controller;
