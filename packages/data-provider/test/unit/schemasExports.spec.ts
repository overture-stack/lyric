import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect } from 'chai';
import { describe, it } from 'mocha';
import ts from 'typescript';

import * as schemasExports from '../../src/schemasExports.js';

const ENTRY_POINT = fileURLToPath(new URL('../../src/schemasExports.ts', import.meta.url));

// Packages that the files reached from the entry point may import at runtime
const ALLOWED_PACKAGES = ['@overture-stack/lectern-dictionary', '@overture-stack/sqon-builder', 'zod'];

// An import or re-export whose names are all types is removed from the compiled JavaScript
const isTypeOnly = (statement: ts.ImportDeclaration | ts.ExportDeclaration): boolean => {
	if (ts.isImportDeclaration(statement)) {
		const importClause = statement.importClause;
		if (!importClause) {
			return false;
		}
		if (importClause.isTypeOnly) {
			return true;
		}
		const namedBindings = importClause.namedBindings;
		return (
			!importClause.name &&
			namedBindings !== undefined &&
			ts.isNamedImports(namedBindings) &&
			namedBindings.elements.every((element) => element.isTypeOnly)
		);
	}
	if (statement.isTypeOnly) {
		return true;
	}
	const exportClause = statement.exportClause;
	return (
		exportClause !== undefined &&
		ts.isNamedExports(exportClause) &&
		exportClause.elements.every((element) => element.isTypeOnly)
	);
};

const getRuntimeImports = (filePath: string): string[] => {
	const sourceFile = ts.createSourceFile(filePath, readFileSync(filePath, 'utf8'), ts.ScriptTarget.Latest);
	return sourceFile.statements
		.filter((statement) => ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement))
		.filter((statement) => !isTypeOnly(statement))
		.map((statement) => statement.moduleSpecifier)
		.filter((moduleSpecifier) => moduleSpecifier !== undefined && ts.isStringLiteral(moduleSpecifier))
		.map((moduleSpecifier) => moduleSpecifier.text);
};

// Lists the packages imported at runtime by the entry point and every file it reaches through relative imports
const getRuntimePackages = (entryPoint: string): string[] => {
	const visitedFiles = new Set<string>();
	const packages = new Set<string>();
	const filesToVisit = [entryPoint];

	while (filesToVisit.length > 0) {
		const filePath = filesToVisit.pop();
		if (filePath === undefined || visitedFiles.has(filePath)) {
			continue;
		}
		visitedFiles.add(filePath);

		for (const specifier of getRuntimeImports(filePath)) {
			if (specifier.startsWith('.')) {
				filesToVisit.push(resolve(dirname(filePath), specifier.replace(/\.js$/, '.ts')));
			} else {
				packages.add(specifier);
			}
		}
	}

	return [...packages].sort();
};

describe('schemas entry point', () => {
	it('imports no package at runtime other than zod, sqon-builder and lectern-dictionary', () => {
		const disallowedPackages = getRuntimePackages(ENTRY_POINT).filter(
			(packageName) => !ALLOWED_PACKAGES.includes(packageName),
		);

		expect(disallowedPackages).to.eql([]);
	});

	it('exports the expected runtime values', () => {
		expect(Object.keys(schemasExports).sort()).to.eql(
			[
				'ACTIVE_SUBMISSION_STATUS',
				'MIGRATION_STATUS',
				'categoryAliasAssignBodySchema',
				'categoryDetailsResponseSchema',
				'categoryListResponseSchema',
				'dictionaryRegisterBodySchema',
				'dictionaryRegisterQuerySchema',
				'dictionaryResponseSchema',
				'dictionaryTemplatesQuerySchema',
				'migrationAuditRecordSchema',
				'migrationIdPathParamsSchema',
				'migrationRecordsQuerySchema',
				'migrationRecordsResponseSchema',
				'migrationSummaryResponseSchema',
				'migrationsByCategoryQuerySchema',
				'migrationsByCategoryResponseSchema',
				'recordExistsResponseSchema',
				'registerDictionaryResultSchema',
				'validationPathParamsSchema',
				'validationQuerySchema',
				'AUDIT_ACTION',
				'VIEW_TYPE',
				'auditDataResponseSchema',
				'auditPaginatedResponseSchema',
				'auditQuerySchema',
				'dataDiffSchema',
				'dataRecordNestedSchema',
				'recordValidationErrorSchema',
				'sqonBodySchema',
				'submittedDataByQueryQuerySchema',
				'submittedDataBySystemIdQuerySchema',
				'submittedDataPaginatedResponseSchema',
				'submittedDataQuerySchema',
				'submittedDataResponseSchema',
				'BATCH_ERROR_TYPE',
				'SUBMISSION_RECORD_ACTION_TYPE',
				'SUBMISSION_RECORD_STATE',
				'SUBMISSION_SORT_FIELD',
				'SUBMISSION_STATUS',
				'SUPPORTED_FILE_EXTENSIONS',
				'activeSubmissionStatusSchema',
				'batchErrorSchema',
				'batchErrorTypeSchema',
				'booleanSchema',
				'categoryIdSchema',
				'categoryOrganizationPathParamsSchema',
				'categoryPathParamsSchema',
				'categorySummarySchema',
				'commitSubmissionResultSchema',
				'dataRecordSchema',
				'dataRecordValueSchema',
				'deleteSubmissionResultSchema',
				'deleteSubmittedDataResultSchema',
				'dictionarySummarySchema',
				'editDataBodySchema',
				'entityDataQuerySchema',
				'entityNameSchema',
				'fileParseResultSchema',
				'filenameEntityPairSchema',
				'organizationSchema',
				'paginatedResponseSchema',
				'paginationMetadataSchema',
				'paginationQuerySchema',
				'positiveIntegerStringSchema',
				'stringNotEmpty',
				'submissionCommitPathParamsSchema',
				'submissionDataSummarySchema',
				'submissionDataSummaryWithTotalSchema',
				'submissionDeleteQuerySchema',
				'submissionDetailsQuerySchema',
				'submissionDetailsResponseSchema',
				'submissionErrorFieldReasonCountSchema',
				'submissionErrorsDownloadAllQuerySchema',
				'submissionErrorsDownloadQuerySchema',
				'submissionErrorsQuerySchema',
				'submissionErrorsSummarySchema',
				'submissionFileDeleteQuerySchema',
				'submissionFileDownloadQuerySchema',
				'submissionFileSummarySchema',
				'submissionIdPathParamsSchema',
				'submissionRecordResponseSchema',
				'submissionStatusSchema',
				'submissionSummaryResponseSchema',
				'submissionsByCategoryQuerySchema',
				'submissionsByCategoryResponseSchema',
				'submitDataBodySchema',
				'submitDataResultSchema',
				'submitFileResultSchema',
				'submitFilesBodySchema',
				'submitFilesQuerySchema',
				'systemIdPathParamsSchema',
			].sort(),
		);
	});
});
