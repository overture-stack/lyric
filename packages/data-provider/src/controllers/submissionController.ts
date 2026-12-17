import type { Response } from 'express';
import JSZip from 'jszip';
import { isEmpty } from 'lodash-es';

import { BaseDependencies } from '../config/config.js';
import { DEFAULT_PAGE, DEFAULT_PAGE_SIZE } from '../config/pagination.js';
import { type AuthConfig, shouldBypassAuth } from '../middleware/auth.js';
import type {
	CommitSubmissionResult,
	DeleteSubmissionResult,
	DeleteSubmittedDataResult,
	SubmissionErrorsSummary,
	SubmissionRecordResponse,
	SubmissionSummaryResponse,
	SubmitDataResult,
	SubmitFileResult,
} from '../schemas/submission.js';
import { getSubmittedFileType } from '../services/submission/submissionFile.js';
import createSubmissionService from '../services/submission/submissionService.js';
import createSubmittedDataService from '../services/submittedData/submmittedData.js';
import { hasUserWriteAccess } from '../utils/authUtils.js';
import { BadRequest, Forbidden, NotFound, StatusConflict } from '../utils/errors.js';
import { columnSeparatorValue, getErrorReportFileName } from '../utils/fileUtils.js';
import { asArray } from '../utils/formatUtils.js';
import { validateRequest } from '../utils/requestValidation.js';
import { resolveCategoryId } from '../utils/resolveCategoryId.js';
import {
	dataDeleteBySystemIdRequestSchema,
	editSingleEntityRequestSchema,
	submissionActiveByOrganizationRequestSchema,
	submissionByIdRequestSchema,
	submissionCommitRequestSchema,
	submissionDeleteRequestSchema,
	submissionDetailsRequestSchema,
	submissionErrorsDownloadAllRequestSchema,
	submissionErrorsDownloadRequestSchema,
	submissionErrorsRequestSchema,
	submissionFileDeleteRequestSchema,
	submissionFileDownloadRequestSchema,
	submissionsByCategoryRequestSchema,
	uploadSingleEntitySubmissionDataRequestSchema,
	uploadSubmissionRequestSchema,
} from '../utils/schemas.js';
import { formatSubmissionFileContent, getDownloadFileName } from '../utils/submissionFileDownload.js';
import { buildSubmissionListOptions } from '../utils/submissionListOptions.js';
import { SUBMISSION_RECORD_ACTION_TYPE } from '../utils/submissionTypes.js';
import {
	formatFieldErrorsAsDelimitedText,
	isSubmissionActive,
	parseSubmissionActionTypes,
} from '../utils/submissionUtils.js';
import { BATCH_ERROR_TYPE, BatchError, type PaginatedResponse } from '../utils/types.js';

const controller = ({
	baseDependencies,
	authConfig,
}: {
	baseDependencies: BaseDependencies;
	authConfig: AuthConfig;
}) => {
	const submissionService = createSubmissionService(baseDependencies);
	const dataService = createSubmittedDataService(baseDependencies);
	const { logger } = baseDependencies;
	const LOG_MODULE = 'SUBMISSION_CONTROLLER';
	return {
		commit: validateRequest(submissionCommitRequestSchema, async (req, res: Response<CommitSubmissionResult>, next) => {
			try {
				const categoryId = await resolveCategoryId(baseDependencies, req.params.categoryId);
				if (categoryId === undefined) {
					throw new NotFound(`Category '${req.params.categoryId}' not found`);
				}
				const submissionId = Number(req.params.submissionId);
				const user = req.user;

				logger.info(LOG_MODULE, `Request Commit Active Submission '${submissionId}' on category '${categoryId}'`);

				const submission = await submissionService.getSubmissionById(submissionId);
				if (!submission) {
					throw new BadRequest(`Submission '${submissionId}' not found`);
				}

				if (!shouldBypassAuth(req, authConfig) && !hasUserWriteAccess(submission.organization, user)) {
					throw new Forbidden(`User is not authorized to commit the submission from '${submission.organization}'`);
				}

				const username = user?.username || '';

				const commitSubmission = await submissionService.commitSubmission(categoryId, submissionId, username);

				return res.status(200).json(commitSubmission);
			} catch (error) {
				next(error);
			}
		}),
		delete: validateRequest(submissionDeleteRequestSchema, async (req, res: Response<DeleteSubmissionResult>, next) => {
			try {
				const submissionId = Number(req.params.submissionId);
				const user = req.user;
				const force = req.query.force?.toLowerCase() === 'true';

				logger.info(LOG_MODULE, `Request Delete Active Submission '${submissionId}'`);

				const submission = await submissionService.getSubmissionById(submissionId);
				if (!submission) {
					throw new BadRequest(`Submission '${submissionId}' not found`);
				}
				if (!shouldBypassAuth(req, authConfig) && !hasUserWriteAccess(submission.organization, user)) {
					throw new Forbidden(`User is not authorized to delete the submission from '${submission.organization}'`);
				}

				if (!isSubmissionActive(submission.status) && !force) {
					throw new StatusConflict('Only active Submissions can be deleted');
				}

				const username = user?.username || '';

				const deleteSubmissionResult = await submissionService.deleteActiveSubmissionById(
					submissionId,
					username,
					force,
				);

				if (isEmpty(deleteSubmissionResult)) {
					throw new NotFound('Active Submission not found');
				}

				return res.status(200).json(deleteSubmissionResult);
			} catch (error) {
				next(error);
			}
		}),
		deleteByFileId: validateRequest(
			submissionFileDeleteRequestSchema,
			async (req, res: Response<SubmitDataResult>, next) => {
				try {
					const submissionId = Number(req.params.submissionId);
					const fileId = Number(req.query.fileId);
					const user = req.user;

					logger.info(LOG_MODULE, `Request Delete file ID '${fileId}' on Submission '${submissionId}'`);

					const submission = await submissionService.getSubmissionById(submissionId);
					if (!submission) {
						throw new BadRequest(`Submission '${submissionId}' not found`);
					}

					if (!shouldBypassAuth(req, authConfig) && !hasUserWriteAccess(submission.organization, user)) {
						throw new Forbidden(
							`User is not authorized to delete the submission data from '${submission.organization}'`,
						);
					}

					const username = user?.username || '';

					const deleteSubmissionEntityResult = await submissionService.deleteByFileId(submissionId, username, fileId);

					if (isEmpty(deleteSubmissionEntityResult)) {
						throw new NotFound('Active Submission not found');
					}

					return res.status(200).json(deleteSubmissionEntityResult);
				} catch (error) {
					next(error);
				}
			},
		),
		deleteSubmittedDataBySystemId: validateRequest(
			dataDeleteBySystemIdRequestSchema,
			async (req, res: Response<DeleteSubmittedDataResult>, next) => {
				try {
					const categoryId = await resolveCategoryId(baseDependencies, req.params.categoryId);
					if (categoryId === undefined) {
						throw new NotFound(`Category '${req.params.categoryId}' not found`);
					}
					const systemId = req.params.systemId;
					const user = req.user;

					logger.info(LOG_MODULE, `Request Delete Submitted Data systemId '${systemId}' on categoryId '${categoryId}'`);

					// get SubmittedData by SystemId
					const foundRecordToDelete = await dataService.getSubmittedDataBySystemId(categoryId, systemId, {
						view: 'flat',
					});

					if (!foundRecordToDelete.result) {
						throw new BadRequest(`No Submitted data found with systemId '${systemId}'`);
					}

					if (
						!shouldBypassAuth(req, authConfig) &&
						!hasUserWriteAccess(foundRecordToDelete.result.organization, user)
					) {
						throw new Forbidden(
							`User is not authorized to delete data from '${foundRecordToDelete.result?.organization}'`,
						);
					}

					const username = user?.username || '';

					const deletedRecordsResult = await dataService.deleteSubmittedDataBySystemId(categoryId, systemId, username);

					return res.status(200).json(deletedRecordsResult);
				} catch (error) {
					next(error);
				}
			},
		),

		editSubmittedData: validateRequest(
			editSingleEntityRequestSchema,
			async (req, res: Response<SubmitDataResult>, next) => {
				try {
					const categoryId = await resolveCategoryId(baseDependencies, req.params.categoryId);
					if (categoryId === undefined) {
						throw new NotFound(`Category '${req.params.categoryId}' not found`);
					}
					const entityName = req.query.entityName;
					const organization = req.query.organization;
					const payload = req.body;
					const user = req.user;

					logger.info(LOG_MODULE, `Request Edit Submitted Data`);

					if (!payload || payload.length == 0) {
						throw new BadRequest(
							'The "payload" parameter is missing or empty. Please include the records in the request for processing.',
						);
					}

					if (!shouldBypassAuth(req, authConfig) && !hasUserWriteAccess(organization, user)) {
						throw new Forbidden(`User is not authorized to edit data from '${organization}'`);
					}

					const username = user?.username || '';

					const editSubmittedDataResult = await dataService.editSubmittedData({
						records: payload,
						entityName,
						categoryId,
						organization,
						username,
					});

					// This response provides the details of data Submission
					return res.status(200).json(editSubmittedDataResult);
				} catch (error) {
					next(error);
				}
			},
		),
		getSubmissionsByCategory: validateRequest(
			submissionsByCategoryRequestSchema,
			async (req, res: Response<PaginatedResponse<SubmissionSummaryResponse>>, next) => {
				try {
					const categoryId = await resolveCategoryId(baseDependencies, req.params.categoryId);
					if (categoryId === undefined) {
						throw new NotFound(`Category '${req.params.categoryId}' not found`);
					}
					const page = parseInt(String(req.query.page)) || DEFAULT_PAGE;
					const pageSize = parseInt(String(req.query.pageSize)) || DEFAULT_PAGE_SIZE;
					const listOptions = buildSubmissionListOptions({
						onlyActive: req.query.onlyActive?.toLowerCase() === 'true',
						organization: req.query.organization,
						sort: req.query.sort,
						status: req.query.status,
						username: req.query.username,
					});

					logger.info(
						LOG_MODULE,
						`Request Submission categoryId '${categoryId}'`,
						`pagination params: page '${page}' pageSize '${pageSize}'`,
						`organizations '${listOptions.filters.organizations}'`,
						`statuses '${listOptions.filters.statuses}'`,
						`sort '${JSON.stringify(listOptions.sort)}'`,
					);

					const submissionsResult = await submissionService.getSubmissionsByCategory(
						categoryId,
						{ page, pageSize },
						listOptions,
					);

					const response: PaginatedResponse<SubmissionSummaryResponse> = {
						pagination: {
							currentPage: page,
							pageSize: pageSize,
							totalPages: Math.ceil(submissionsResult.metadata.totalRecords / pageSize),
							totalRecords: submissionsResult.metadata.totalRecords,
						},
						records: submissionsResult.result,
					};

					return res.status(200).json(response);
				} catch (error) {
					next(error);
				}
			},
		),
		getSubmissionById: validateRequest(
			submissionByIdRequestSchema,
			async (req, res: Response<SubmissionSummaryResponse>, next) => {
				try {
					const submissionId = Number(req.params.submissionId);

					logger.info(LOG_MODULE, `Request Active Submission submissionId '${submissionId}'`);

					const submission = await submissionService.getSubmissionById(submissionId);

					if (isEmpty(submission)) {
						throw new NotFound('Submission not found');
					}

					return res.status(200).json(submission);
				} catch (error) {
					next(error);
				}
			},
		),
		getSubmissionDetailsById: validateRequest(
			submissionDetailsRequestSchema,
			async (req, res: Response<PaginatedResponse<SubmissionRecordResponse>>, next) => {
				try {
					const submissionId = Number(req.params.submissionId);
					const entityNames = asArray(req.query.entityNames || []);
					const fileId = req.query.fileId ? Number(req.query.fileId) : undefined;

					const actionTypes = parseSubmissionActionTypes(
						req.query.actionTypes || SUBMISSION_RECORD_ACTION_TYPE.options,
					);

					// query params
					const page = parseInt(String(req.query.page)) || DEFAULT_PAGE;
					const pageSize = parseInt(String(req.query.pageSize)) || DEFAULT_PAGE_SIZE;

					logger.info(LOG_MODULE, `Request Submission Details by ID '${submissionId}'`);

					const submission = await submissionService.getSubmissionDetailsById({
						submissionId,
						paginationOptions: { page, pageSize },
						filterOptions: { entityNames, actionTypes, fileId },
					});

					return res.status(200).json(submission);
				} catch (error) {
					next(error);
				}
			},
		),
		getSubmissionErrorsSummaryByFileId: validateRequest(
			submissionErrorsRequestSchema,
			async (req, res: Response<SubmissionErrorsSummary>, next) => {
				try {
					const submissionId = Number(req.params.submissionId);
					const fileId = parseInt(req.query.fileId);

					logger.info(
						LOG_MODULE,
						`Request Submission errors summary for fileId '${fileId}' on Submission '${submissionId}'`,
					);

					const summary = await submissionService.getSubmissionErrorsSummaryByFileId({ submissionId, fileId });

					return res.status(200).json(summary);
				} catch (error) {
					next(error);
				}
			},
		),
		downloadFileById: validateRequest(submissionFileDownloadRequestSchema, async (req, res, next) => {
			try {
				const submissionId = Number(req.params.submissionId);
				const fileId = Number(req.query.fileId);
				const fileType = req.query.fileType === 'tsv' ? 'tsv' : 'csv';

				logger.info(LOG_MODULE, `Request Download file ID '${fileId}' on Submission '${submissionId}'`);

				const fileData = await submissionService.getSubmissionFileData(submissionId, fileId);
				const content = formatSubmissionFileContent(fileData, fileType);
				const downloadFileName = getDownloadFileName(fileData, fileType);

				res.set({
					'Content-Disposition': `attachment; filename="${downloadFileName}"`,
					'Content-Type': fileType === 'tsv' ? 'text/tab-separated-values' : 'text/csv',
				});

				return res.status(200).send(content);
			} catch (error) {
				next(error);
			}
		}),
		downloadSubmissionErrorsByFileId: validateRequest(submissionErrorsDownloadRequestSchema, async (req, res, next) => {
			try {
				const submissionId = Number(req.params.submissionId);
				const fileId = parseInt(req.query.fileId);
				const fileType = req.query.fileType ?? 'csv';

				logger.info(
					LOG_MODULE,
					`Request download Submission errors for fileId '${fileId}' on Submission '${submissionId}' as '${fileType}'`,
				);

				const { entityName, errors } = await submissionService.getSubmissionErrorsByFileId({ submissionId, fileId });

				const content = formatFieldErrorsAsDelimitedText(errors, columnSeparatorValue[fileType]);
				const downloadFileName = getErrorReportFileName({ submissionId, fileId, entityName, fileType });

				res.set({
					'Content-Disposition': `attachment; filename=${downloadFileName}`,
					'Content-Type': fileType === 'tsv' ? 'text/tab-separated-values' : 'text/csv',
				});

				return res.status(200).send(content);
			} catch (error) {
				next(error);
			}
		}),
		downloadAllSubmissionErrors: validateRequest(submissionErrorsDownloadAllRequestSchema, async (req, res, next) => {
			try {
				const submissionId = Number(req.params.submissionId);
				const fileType = req.query.fileType ?? 'csv';

				logger.info(
					LOG_MODULE,
					`Request download of all Submission errors on Submission '${submissionId}' as '${fileType}'`,
				);

				const reports = await submissionService.getSubmissionErrorReportsBySubmissionId({ submissionId });

				const zip = new JSZip();
				reports.forEach(({ fileId, entityName, errors }) => {
					zip.file(
						getErrorReportFileName({ submissionId, fileId, entityName, fileType }),
						formatFieldErrorsAsDelimitedText(errors, columnSeparatorValue[fileType]),
					);
				});
				const zipContent = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });

				res.set({
					'Content-Disposition': `attachment; filename=submission_${submissionId}_all_errors.zip`,
					'Content-Type': 'application/zip',
				});

				return res.status(200).send(zipContent);
			} catch (error) {
				next(error);
			}
		}),
		getActiveByOrganization: validateRequest(
			submissionActiveByOrganizationRequestSchema,
			async (req, res: Response<SubmissionSummaryResponse>, next) => {
				try {
					const categoryId = await resolveCategoryId(baseDependencies, req.params.categoryId);
					if (categoryId === undefined) {
						throw new NotFound(`Category '${req.params.categoryId}' not found`);
					}
					const organization = req.params.organization;

					logger.info(
						LOG_MODULE,
						`Request Active Submission categoryId '${categoryId}' and organization '${organization}'`,
					);

					// Get username from auth
					const username = req.user?.username || '';

					const activeSubmission = await submissionService.getActiveSubmissionByOrganization({
						categoryId,
						username,
						organization,
					});

					if (isEmpty(activeSubmission)) {
						throw new NotFound('Active Submission not found');
					}

					return res.status(200).json(activeSubmission);
				} catch (error) {
					next(error);
				}
			},
		),
		submit: validateRequest(
			uploadSingleEntitySubmissionDataRequestSchema,
			async (req, res: Response<SubmitDataResult>, next) => {
				try {
					const categoryId = await resolveCategoryId(baseDependencies, req.params.categoryId);
					if (categoryId === undefined) {
						throw new NotFound(`Category '${req.params.categoryId}' not found`);
					}
					const entityName = req.query.entityName;
					const organization = req.query.organization;
					const payload = req.body;
					const user = req.user;

					// TODO: Validate file-entity map in body: no duplicate filenames, and that entities exist in schemaNames

					logger.info(
						LOG_MODULE,
						`Submission Request: categoryId '${categoryId}'`,
						` organization '${organization}'`,
						` entityName '${entityName}'`,
					);

					// TODO: parse body payload

					if (!payload || !Array.isArray(payload) || payload.length == 0) {
						throw new BadRequest(
							'The "payload" parameter is missing or empty. Please include the records in the request for processing.',
						);
					}

					if (!shouldBypassAuth(req, authConfig) && !hasUserWriteAccess(organization, user)) {
						throw new Forbidden(`User is not authorized to submit data to '${organization}'`);
					}

					const username = user?.username || '';

					const resultSubmission = await submissionService.submit({
						data: { [entityName]: payload },
						categoryId,
						organization,
						username,
					});

					if (resultSubmission.status === 'UNKNOWN_CATEGORY') {
						throw new BadRequest(resultSubmission.description);
					}

					// This response provides the details of data Submission
					return res.status(200).json(resultSubmission);
				} catch (error) {
					next(error);
				}
			},
		),

		submitFiles: validateRequest(uploadSubmissionRequestSchema, async (req, res: Response<SubmitFileResult>, next) => {
			try {
				const categoryId = await resolveCategoryId(baseDependencies, req.params.categoryId);
				if (categoryId === undefined) {
					throw new NotFound(`Category '${req.params.categoryId}' not found`);
				}
				const files = Array.isArray(req.files) ? req.files : [];
				const organization = req.query.organization;
				const fileEntityMap = req.body;
				const sync = req.query.sync === 'true';
				// Get username from auth
				const username = req.user?.username || '';

				logger.info(
					LOG_MODULE,
					`Upload Submission Request: categoryId '${categoryId}'`,
					` organization '${organization}'`,
					` files '${files?.map((f) => f.originalname)}'`,
					` fileEntityMap ${JSON.stringify(fileEntityMap)}`,
				);

				if (!shouldBypassAuth(req, authConfig) && !hasUserWriteAccess(organization, req.user)) {
					throw new Forbidden(`User is not authorized to submit data to '${organization}'`);
				}

				if (!files || files.length == 0) {
					throw new BadRequest(
						'The "files" parameter is missing or empty. Please include files in the request for processing.',
					);
				}

				// sort files into validFiles and fileErrors based on correct file extension
				const { validFiles, fileErrors } = files.reduce<{
					validFiles: Express.Multer.File[];
					fileErrors: BatchError[];
				}>(
					(acc, file) => {
						const fileTypeResult = getSubmittedFileType(file);
						if (fileTypeResult.success) {
							acc.validFiles.push(file);
						} else {
							const batchError: BatchError = {
								type: BATCH_ERROR_TYPE.INVALID_FILE_EXTENSION,
								message: fileTypeResult.data.message,
								batchName: file.originalname,
							};
							acc.fileErrors.push(batchError);
						}
						return acc;
					},
					{ validFiles: [], fileErrors: [] },
				);

				const submitFilesResult = await submissionService.submitFiles({
					files: validFiles,
					categoryId,
					organization,
					username,
					fileEntityMap,
					sync,
				});

				if (submitFilesResult.status === 'UNKNOWN_CATEGORY') {
					throw new BadRequest(submitFilesResult.description);
				}

				// If any files were successfully accepted and processing has started, we return 200 (maybe with batch errors)
				// otherwise, return 400 since nothing the user sent was successful.
				const responseStatus = submitFilesResult.inProcessEntities.length > 0 ? 200 : 400;

				return res
					.status(responseStatus)
					.json({ ...submitFilesResult, batchErrors: [...fileErrors, ...submitFilesResult.batchErrors] });

				// This response provides the details of file Submission
			} catch (error) {
				next(error);
			}
		}),
	};
};

export default controller;
