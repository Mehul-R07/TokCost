// test.js
import { getEncoding, encodingForModel } from "js-tiktoken";
import * as readline from 'readline/promises';
import { stdin as input, stdout as output } from 'node:process';

try {
    const rl = readline.createInterface({input, output});

    // Option 1: pick an encoding by name
    const enc = getEncoding("o200k_base");   // GPT-4o / o1 / o3 / GPT-4.1
    // const enc = getEncoding("cl100k_base"); // GPT-4 / GPT-3.5-turbo

    // Option 2: pick the encoding from a model name
    // const enc = encodingForModel("gpt-4o");

    // const text = await rl.question('Write prompt to calculate tokens used: \n')
    // rl.close();

    // const text = "India is my country, and I am immensely proud of its glorious culture. It is a land of diversity, where people of different religions and languages ​​live together in harmony. 'Unity in diversity' is our nation's greatest strength. Our country's rich history, sacred rivers like the Ganges, and the sacrifices of our brave soldiers make it unique in the world. Today, India is steadily progressing in education, science, technology, and economy.";
    // const text = "भारत मेरा देश है और मुझे इसकी गौरवशाली संस्कृति पर अत्यधिक गर्व है। यह विविधताओं का देश है, जहाँ विभिन्न धर्मों और भाषाओं के लोग एक साथ मिलकर रहते हैं। 'अनेकता में एकता' ही हमारे देश की सबसे बड़ी शक्ति है। हमारे देश का विशाल इतिहास, गंगा जैसी पवित्र नदियाँ और वीर जवानों का बलिदान इसे पूरी दुनिया में अनोखा बनाता है। आज भारत शिक्षा, विज्ञान, तकनीक और आर्थिक रूप से प्रगति के पथ पर निरंतर आगे बढ़ रहा है।";
    // const text = "ભારત મારો દેશ છે, અને મને તેની ભવ્ય સંસ્કૃતિ પર ખૂબ ગર્વ છે. તે વિવિધતાની ભૂમિ છે, જ્યાં વિવિધ ધર્મો અને ભાષાઓના લોકો સુમેળમાં સાથે રહે છે. 'વિવિધતામાં એકતા' એ આપણા રાષ્ટ્રની સૌથી મોટી તાકાત છે. આપણા દેશનો સમૃદ્ધ ઇતિહાસ, ગંગા જેવી પવિત્ર નદીઓ અને આપણા બહાદુર સૈનિકોના બલિદાન તેને વિશ્વમાં અનન્ય બનાવે છે. આજે, ભારત શિક્ષણ, વિજ્ઞાન, ટેકનોલોજી અને અર્થતંત્રમાં સતત પ્રગતિ કરી રહ્યું છે.";
    // const text = "Bharat mera desh hai aur mujhe iski gauravshali sanskriti par bahut garv hai. Yeh vividhataon ka desh hai, jahan alag-alag dharmon aur bhashaon ke log ek saath mil-jul kar rehte hain. 'Anekta mein Ekta' hi hamare desh ki sabse badi shakti hai. Hamare desh ka vishal itihaas, Ganga jaisi pavitra nadiyan aur veer jawano ka balidaan ise poori duniya mein anokha banata hai. Aaj Bharat shiksha, vigyan, takneek aur aarthik roop se pragati ke path par lagataar aage badh raha hai.";


    const data = {
        name: "Rahul",
        age: 22,
        city: "Ahmedabad",
        skills: ["JavaScript", "Python", "React"],
        isStudent: true,
        };

const text = JSON.stringify(data, null, 2);   // object → string
// const tokens = enc.encode(text);


    // const text = `{"name":"Rahul","age":22,"city":"Ahmedabad","skills":["JavaScript","Python","React"],"isStudent":true}`

    const tokens = enc.encode(text);   // array of token IDs

    console.log(tokens);               // e.g. [13225, 11, 2375, ...]
    console.log(tokens.length);        // token count
    console.log(enc.decode(tokens));   // back to the original string
      
 process.exit(0)
} catch (error) {
 console.log(error)   
 process.exit(0)
}

