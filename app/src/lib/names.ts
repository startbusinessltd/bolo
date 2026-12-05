// Spoken first names: speech services often mis-spell Indian names ("Ankit" -> "Angkit", "Anky", "Anktet").
// We give the service a short hint with Indian names, then snap what was heard to the nearest common first name by sound.
// Nothing here leaves the device except the fixed hint text below.

const NAMES = `Aarav Aarti Aarush Aashish Abhay Abhijeet Abhinav Abhishek Aditi Aditya Afreen Ajay Ajit Akash Akhil Akshay Akshara Alok Aman
Amar Amit Amita Amrita Anand Ananya Anil Anita Anjali Anjana Ankit Ankita Ankur Anmol Anshul Anu Anuj Anupam Anurag Anushka Anwar Aparna
Archana Arif Arjun Arnav Arpita Arun Aruna Arvind Asha Ashish Ashok Ashwin Atul Ayaan Ayesha Ayush Babita Balaji Bhavna Bhavya Bharat
Bhumika Chaitanya Chandan Chetan Chirag Darshan Deepa Deepak Deepika Dev Devendra Dhruv Diksha Dinesh Disha Divya Durga Ekta Faisal Farhan
Fatima Gaurav Gautam Geeta Girish Gopal Govind Harish Harsh Harsha Harshit Hema Himanshu Hitesh Imran Indu Irfan Ishaan Ishita Jagdish
Jai Jaya Jayesh Jitendra Jyoti Kabir Kajal Kamal Kanika Karan Kartik Kavita Kavya Keshav Kiran Kishore Komal Krishna Kriti Kunal Kushal
Lakshmi Lalit Lata Madhav Madhu Mahesh Mahima Manish Manisha Manoj Mansi Mayank Meena Meera Megha Mihir Mohan Mohit Mukesh Mukul Nandini
Naveen Naresh Neel Neelam Neeraj Neha Nidhi Nikhil Nikita Nilesh Nisha Nitin Nitya Om Pallavi Pankaj Parth Pawan Payal Pooja Prabhat
Pradeep Prakash Pranav Prashant Pratik Pratibha Praveen Preeti Prem Priya Priyanka Puneet Rachna Radha Raghav Rahul Raj Rajat Rajesh
Rajiv Rakesh Ram Ramesh Rani Ravi Reena Rekha Renu Reshma Rishabh Ritesh Ritika Ritu Rohan Rohit Ronak Roshni Ruchi Rupal Sachin Sagar
Sahil Sakshi Salman Sameer Sandeep Sanjay Sanjana Sapna Sarita Satish Saurabh Seema Shalini Shankar Sharad Shikha Shilpa Shivam Shiv Shobha
Shreya Shubham Shweta Siddharth Simran Sneha Sonal Sonia Sourav Subhash Sudha Sujata Sumit Sunil Sunita Suraj Suresh Sushma Swati Tanmay
Tanvi Tarun Tejas Tushar Uday Uma Umesh Usha Utkarsh Vaibhav Vandana Varun Vasu Vedant Vibha Vidya Vijay Vikas Vikram Vinay Vineet Vinod
Vipin Vishal Vishnu Vivek Yash Yogesh Zainab Zoya Ahmed Aisha Ali Arshad Hassan Javed Nadeem Rizwan Sana Shahid Sohail Tariq Yusuf
Gurpreet Harpreet Jaspreet Manpreet Navneet Simranjeet Amandeep Baldev Gurdeep Kuldeep Ranjit Mary John Joseph Thomas Anthony Priyesh
Ankush Akanksha Avinash Ayushi Chandni Gunjan Hemant Jatin Kapil Kirti Lokesh Mamta Nehal Pinky Rinku Sonu Monu Bunty Chintu Golu`
  .split(/\s+/).filter(Boolean);

/** Fixed hint for the speech service: it spells names it has just "seen" much better. Under 200 characters (server limit). */
export const NAME_PROMPT = 'Mera naam Ankit hai. My name is Priya. Rahul, Sneha, Amit, Pooja, Arjun, Neha, Vikram, Anjali, Rohit, Kavya, Imran, Gurpreet.';

/** Sound key: spellings that sound alike get the same key ("Angkit"/"Ankit", "Preeti"/"Priti", "Vikas"/"Wikas"). */
function key(s: string): string {
  let k = s.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');
  k = k.replace(/ng(?=[kg])/g, 'n').replace(/ph/g, 'f').replace(/w/g, 'v').replace(/z/g, 'j').replace(/q/g, 'k').replace(/ck/g, 'k').replace(/c(?!h)/g, 'k')
    .replace(/ee|ii|ey$|y$|ie$/g, 'i').replace(/oo|ou/g, 'u').replace(/([bcdgkpst])h/g, '$1').replace(/y/g, 'i').replace(/(.)\1+/g, '$1');
  // a trailing vowel is often swallowed ("Ankit"/"Ankita" stay apart, but "Raj"/"Raja" may meet): keep it
  return k;
}

function dist(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}

const KEYS = NAMES.map((n) => ({ n, k: key(n) }));

/**
 * The nearest common first names to what was heard, best first (at most `max`). Empty when nothing is close:
 * an uncommon name is then kept as heard.
 */
export function nearNames(heard: string, max = 3): string[] {
  const k = key(heard);
  if (k.length < 2) return [];
  const limit = k.length <= 4 ? 1 : 2;
  return KEYS.filter(({ k: nk }) => nk[0] === k[0]).map(({ n, k: nk }) => ({ n, d: dist(k, nk) }))
    .filter((x) => x.d <= limit).sort((a, b) => a.d - b.d || a.n.length - b.n.length).slice(0, max).map((x) => x.n);
}

/** "Angkit Sharma" -> { best: "Ankit Sharma", options: ["Ankit Sharma", "Ankita Sharma", "Angkit Sharma"] }. */
export function snapName(heard: string): { best: string; options: string[] } {
  if (!heard) return { best: '', options: [] };
  const [first, ...rest] = heard.split(' ');
  const tail = rest.length ? ' ' + rest.join(' ') : '';
  const exact = NAMES.find((n) => n.toLowerCase() === first.toLowerCase());
  const near = exact ? [exact, ...nearNames(first).filter((n) => n !== exact)] : nearNames(first);
  const firsts = [...new Set([...near.slice(0, 2), first])];
  const options = firsts.map((f) => (f + tail).slice(0, 24));
  return { best: options[0], options };
}
