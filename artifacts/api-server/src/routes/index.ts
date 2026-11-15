import { Router, type IRouter } from 'express';
import glyphRouter from './glyph';
import glyphNativeRouter from './glyph-native';
import glyphSystemRouter from './glyph-system';
import glyphGmailRouter from './glyph-gmail';
import glyphContactsRouter from './glyph-contacts';
import glyphCompaniesRouter from './glyph-companies';
import glyphCalendarRouter from './glyph-calendar';
import glyphLibraryRouter from './glyph-library';

const router: IRouter = Router();

router.use(glyphSystemRouter);
router.use(glyphGmailRouter);
router.use(glyphCalendarRouter);
router.use(glyphLibraryRouter);
router.use(glyphRouter);
router.use(glyphNativeRouter);
router.use(glyphContactsRouter);
router.use(glyphCompaniesRouter);

export default router;
