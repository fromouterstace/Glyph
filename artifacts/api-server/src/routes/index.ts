import { Router, type IRouter } from 'express';
import glyphRouter from './glyph';
import glyphSystemRouter from './glyph-system';
import glyphSecurityRouter from './glyph-security';
import glyphGmailRouter from './glyph-gmail';
import glyphCalendarRouter from './glyph-calendar';
import glyphLibraryRouter from './glyph-library';
import glyphSequencesRouter from './glyph-sequences';
import glyphSequenceGroupsRouter from './glyph-sequence-groups';
import glyphIndividualSequencesRouter from './glyph-individual-sequences';
import glyphSlackRouter from './glyph-slack';
import glyphCrmRouter from './glyph-crm';
import glyphSalesforceRouter from './glyph-salesforce';
import glyphAnthropicSkillsRouter from './glyph-anthropic-skills';

const router: IRouter = Router();

router.use(glyphSystemRouter);
router.use(glyphSecurityRouter);
router.use(glyphGmailRouter);
router.use(glyphCalendarRouter);
router.use(glyphLibraryRouter);
router.use(glyphSequencesRouter);
router.use(glyphSequenceGroupsRouter);
router.use(glyphIndividualSequencesRouter);
router.use(glyphSlackRouter);
router.use(glyphCrmRouter);
router.use(glyphSalesforceRouter);
router.use(glyphAnthropicSkillsRouter);
router.use(glyphRouter);

export default router;
