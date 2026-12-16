import { NextFunction, Request, Response } from 'express';
import type { ParamsDictionary, RequestHandler } from 'express-serve-static-core';
import type { ParsedQs } from 'qs';
import { ZodError, type ZodType, type ZodTypeDef } from 'zod';

import type { UserSession } from '../middleware/auth.js';
import { BadRequest, InternalServerError } from './errors.js';

export declare type RequestValidation<TBody, TQuery, TParams> = {
	body?: ZodType<TBody, ZodTypeDef, unknown>;
	query?: ZodType<TQuery>;
	pathParams?: ZodType<TParams>;
};

type RequestWithUser<
	TParams extends ParamsDictionary = ParamsDictionary,
	TBody = unknown,
	TQuery extends ParsedQs = ParsedQs,
	TResponse = unknown,
> = Request<TParams, TResponse, TBody, TQuery> & {
	user?: UserSession;
};
/**
 * Creates a request handler that validates the request's body, query and path parameters against `schema` before
 * calling `handler`. The body is replaced by its parsed value; the query and path parameters are left as received.
 *
 * The type of the response body is taken from the type of `handler`'s `res` parameter, and is `unknown` when `res` has
 * no type annotation.
 *
 * Validation failures are passed to `next` rather than thrown:
 * - `BadRequest`, listing every issue, when any part of the request does not match its schema.
 * - `InternalServerError` when a schema throws an error that is not a `ZodError`.
 *
 * @example
 * validateRequest(submissionByIdRequestSchema, async (req, res: Response<SubmissionSummaryResponse>, next) => {
 * 	res.status(200).json(await getSubmission(req.params.submissionId));
 * });
 */
export function validateRequest<
	TBody,
	TQuery extends ParsedQs = ParsedQs,
	TParams extends ParamsDictionary = ParamsDictionary,
	TResponse = unknown,
>(
	schema: RequestValidation<TBody, TQuery, TParams>,
	handler: (
		req: RequestWithUser<TParams, TBody, TQuery, TResponse>,
		res: Response<TResponse>,
		next: NextFunction,
	) => unknown,
): RequestHandler<TParams, TResponse, TBody, TQuery> {
	const LOG_MODULE = 'REQUEST_VALIDATION';
	return async (req, res, next) => {
		try {
			if (schema.body) {
				req.body = schema.body.parse(req.body);
			}

			if (schema.query) {
				schema.query.parse(req.query);
			}

			if (schema.pathParams) {
				schema.pathParams.parse(req.params);
			}

			return handler(req, res, next);
		} catch (error) {
			if (error instanceof ZodError) {
				const errorMessages = error.errors.map((issue) => `${issue.path.join('.')} is ${issue.message}`).join(' | ');
				console.log(LOG_MODULE, req.method, req.url, JSON.stringify(errorMessages));
				next(new BadRequest(errorMessages));
			} else {
				console.error(LOG_MODULE, req.method, req.url, 'Internal Server Error');
				next(new InternalServerError());
			}
		}
	};
}
