// Hello World Test File
function helloWorld() {
    console.log('Hello, World from AI!');
    return 'Hello, World from AI!';
}

function greet(name) {
    console.log(`Hello, ${name}!`);
    return `Hello, ${name}!`;
}

// Export for testing
module.exports = {
    helloWorld,
    greet
};
