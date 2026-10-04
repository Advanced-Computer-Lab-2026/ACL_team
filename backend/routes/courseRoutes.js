import express from 'express';
import multer from 'multer';
import { protect, restrictTo } from '../middleware/auth.js';
import {
  getCourses, getCourseById, createCourse, updateCourse, deleteCourse,
} from '../controllers/coursesController.js';
import importCourses from '../controllers/courseImportController.js';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

router.use(protect, restrictTo('administrator'));

router.get('/', getCourses);
router.get('/:id', getCourseById);
router.post('/', createCourse);
router.put('/:id', updateCourse);
router.delete('/:id', deleteCourse);
router.post('/import', upload.single('file'), importCourses);

export default router;