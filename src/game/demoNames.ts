// Name pool for the Demo button (testing only): 50 Indian + 50 Western names.
const INDIAN_NAMES = [
  'Aarav', 'Vivaan', 'Aditya', 'Arjun', 'Rohan',
  'Karan', 'Rahul', 'Siddharth', 'Vikram', 'Ishaan',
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
  'Emma', 'Sophia', 'Olivia', 'Charlotte', 'Amelia',
  'Grace', 'Emily', 'Chloe', 'Hannah', 'Lily',
  'Michael', 'Sarah', 'David', 'Laura', 'Thomas',
  'George', 'Samuel', 'Benjamin', 'Alexander', 'Matthew',
  'Isabella', 'Mia', 'Ella', 'Victoria', 'Natalie',
  'Andrew', 'Joshua', 'Nathan', 'Edward', 'Patrick',
  'Rachel', 'Megan', 'Jessica', 'Katherine', 'Abigail',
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
