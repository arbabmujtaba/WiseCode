const mongoose = require('mongoose');
const {Schema} = mongoose;

const userSchema = new Schema({
    firstName:{
        type: String,
        required: true,
        minLength:3,
        maxLength:20
    },
    lastName:{
        type:String,
        minLength:3,
        maxLength:20,
    },
    emailId:{
        type:String,
        required:true,
        unique:true,
        trim: true,
        lowercase:true,
        immutable: true,
    },
    role:{
        type:String,
        enum:['user','admin'],
        default: 'user'
    },
    problemSolved:{
        type:[{
            type:Schema.Types.ObjectId,
            ref:'problem'
        }],
    },
    password:{
        type:String,
        required: true
    }
},{
    timestamps:true
});

userSchema.post('findOneAndDelete', async function (userInfo) {
    if (userInfo) {
      const id = userInfo._id;
      // Required lazily: these models are not needed until an account is deleted.
      const Post = require('./Post');
      await Promise.all([
        mongoose.model('submission').deleteMany({ userId: id }),
        require('./Progress').deleteMany({ userId: id }),
        require('./Explanation').deleteMany({ userId: id }),
        Post.deleteMany({ author: id }),
        Post.updateMany(
          { $or: [{ likes: id }, { participants: id }, { 'comments.author': id }] },
          { $pull: { likes: id, participants: id, comments: { author: id } } }
        ),
      ]);
    }
});


const User = mongoose.model("user",userSchema);

module.exports = User;
