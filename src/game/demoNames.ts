// Name pool for the Demo button (testing only): Indian + Western first names, each at most 8 characters long (the player-name limit).
const INDIAN_NAMES = [
  'Aarav', 'Vivaan', 'Aditya', 'Arjun', 'Rohan',
  'Karan', 'Rahul', 'Vikram', 'Ishaan',
  'Ananya', 'Priya', 'Diya', 'Kavya', 'Meera',
  'Neha', 'Riya', 'Sneha', 'Pooja', 'Aisha',
  'Rajesh', 'Sunita', 'Amit', 'Deepa', 'Manish',
  'Nikhil', 'Varun', 'Harsh', 'Yash', 'Kunal',
  'Tanvi', 'Shreya', 'Nisha', 'Anjali', 'Divya',
  'Suresh', 'Ramesh', 'Gaurav', 'Ankit', 'Pranav',
  'Lakshmi', 'Radha', 'Swati', 'Ishita', 'Mansi',
  'Devansh', 'Aryan', 'Kabir', 'Tara', 'Zoya',
];

const WESTERN_NAMES = [
  'James', 'Oliver', 'William', 'Henry', 'Jack',
  'Daniel', 'Ethan', 'Lucas', 'Noah', 'Ryan',
  'Emma', 'Sophia', 'Olivia', 'Amelia',
  'Grace', 'Emily', 'Chloe', 'Hannah', 'Lily',
  'Michael', 'Sarah', 'David', 'Laura', 'Thomas',
  'George', 'Samuel', 'Benjamin', 'Matthew',
  'Isabella', 'Mia', 'Ella', 'Victoria', 'Natalie',
  'Andrew', 'Joshua', 'Nathan', 'Edward', 'Patrick',
  'Rachel', 'Megan', 'Jessica', 'Abigail',
  'Liam', 'Mason', 'Harper', 'Zoe', 'Scarlett',
];

export const DEMO_NAMES = [...INDIAN_NAMES, ...WESTERN_NAMES];

/** Picks `count` distinct random names. */
export function pickDemoNames(count: number): string[] {
  const pool = [...DEMO_NAMES];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}
