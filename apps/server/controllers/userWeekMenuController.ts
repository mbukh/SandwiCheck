import { type DayOfWeek, DAYS_OF_WEEK, type WeekMenuItemDto } from '@sandwicheck/shared';
import createHttpError from 'http-errors';
import type mongoose from 'mongoose';
import Sandwich from '#models/SandwichModel.ts';
import type { IDayMenuItem } from '#models/UserModel.ts';
import User from '#models/UserModel.ts';

const DAYS_OF_WEEK_SET = new Set<string>(DAYS_OF_WEEK);

const isDayOfWeek = (value: string | undefined): value is DayOfWeek =>
  value !== undefined && DAYS_OF_WEEK_SET.has(value);

/*
 * @desc    Add a sandwich to the week menu
 * @route   PUT /api/users/:userId/week-menu/:day
 * @access  Private
 */
export const addSandwichToWeekMenu = async (
  userId: string,
  day: string,
  input: WeekMenuItemDto,
): Promise<IDayMenuItem[]> => {
  const { sandwichId } = input;

  if (!isDayOfWeek(day)) {
    throw createHttpError.BadRequest('A valid day of the week is required');
  }

  if (!sandwichId) {
    throw createHttpError.BadRequest('Sandwich ID is required');
  }

  // Reject references to sandwiches that don't exist, so the week menu never accrues dangling ids.
  const sandwichExists = await Sandwich.exists({ _id: sandwichId });
  if (!sandwichExists) {
    throw createHttpError.NotFound('Sandwich not found');
  }

  const user = await User.findById(userId);

  if (!user) {
    throw createHttpError.NotFound('User not found');
  }

  user.weekMenu ??= {};
  const dayMenu = (user.weekMenu[day] ??= []);

  const existingEntry = dayMenu.find((sandwichEntry) => sandwichEntry.sandwichId.equals(sandwichId));

  if (existingEntry) {
    existingEntry.quantity += 1;
  } else {
    dayMenu.push({ sandwichId: sandwichId as unknown as mongoose.Types.ObjectId, quantity: 1 });
  }

  await user.save();

  return dayMenu;
};

/*
 * @desc    Remove a sandwich from the week menu
 * @route   DELETE /api/users/:userId/week-menu/:day
 * @access  Private
 */
export const removeSandwichFromWeekMenu = async (
  userId: string,
  day: string,
  input: WeekMenuItemDto,
): Promise<IDayMenuItem[]> => {
  const { sandwichId } = input;

  if (!isDayOfWeek(day)) {
    throw createHttpError.BadRequest('A valid day of the week is required');
  }

  if (!sandwichId) {
    throw createHttpError.BadRequest('Sandwich ID is required');
  }

  const user = await User.findById(userId);

  if (!user) {
    throw createHttpError.NotFound('User not found');
  }

  const dayMenu = user.weekMenu?.[day];

  if (!dayMenu) {
    throw createHttpError.NotFound('No sandwich found in the week menu for this day');
  }

  const existingEntry = dayMenu.find((sandwichEntry) => sandwichEntry.sandwichId.equals(sandwichId));

  if (!existingEntry) {
    throw createHttpError.BadRequest('Sandwich not found in the week menu for this day');
  }

  if (existingEntry.quantity > 1) {
    existingEntry.quantity -= 1;
  } else {
    dayMenu.splice(dayMenu.indexOf(existingEntry), 1);
  }

  await user.save();

  return dayMenu;
};
